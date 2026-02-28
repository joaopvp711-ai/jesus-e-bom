import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import { CallType } from '../types';

export function useWebRTC(socket: Socket | null, localStream: MediaStream | null) {
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isCalling, setIsCalling] = useState(false);
  const [incomingCall, setIncomingCall] = useState<{ from: string; fromName: string; type: CallType; offer: RTCSessionDescriptionInit } | null>(null);
  const [callActive, setCallActive] = useState(false);
  const [targetUserId, setTargetUserId] = useState<string | null>(null);
  const iceCandidateQueue = useRef<RTCIceCandidateInit[]>([]);

  const configuration = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };

  const createPeerConnection = (toId: string, stream: MediaStream | null) => {
    if (peerConnection.current) {
      peerConnection.current.close();
    }

    const pc = new RTCPeerConnection(configuration);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        console.log("Sending ICE candidate to:", toId);
        socket?.emit('ice-candidate', { to: toId, candidate: event.candidate });
      }
    };

    pc.onconnectionstatechange = () => {
      console.log("Connection state changed:", pc.connectionState);
    };

    pc.oniceconnectionstatechange = () => {
      console.log("ICE connection state changed:", pc.iceConnectionState);
    };

    pc.ontrack = (event) => {
      console.log("Remote track received:", event.track.kind);
      if (event.streams && event.streams[0]) {
        console.log("Setting remote stream from track event");
        setRemoteStream(event.streams[0]);
      }
    };

    if (stream) {
      console.log("Adding local tracks to peer connection");
      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });
    }

    peerConnection.current = pc;
    return pc;
  };

  const processIceQueue = async () => {
    if (peerConnection.current && peerConnection.current.remoteDescription) {
      while (iceCandidateQueue.current.length > 0) {
        const candidate = iceCandidateQueue.current.shift();
        if (candidate) {
          try {
            await peerConnection.current.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (e) {
            console.error('Error adding queued ice candidate', e);
          }
        }
      }
    }
  };

  const startCall = async (toId: string, type: CallType, fromName: string, stream: MediaStream) => {
    setTargetUserId(toId);
    setIsCalling(true);
    const pc = createPeerConnection(toId, stream);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket?.emit('call-user', { to: toId, offer, fromName, type });
  };

  const answerCall = async (stream: MediaStream) => {
    if (!incomingCall) return;
    setTargetUserId(incomingCall.from);
    const pc = createPeerConnection(incomingCall.from, stream);
    await pc.setRemoteDescription(new RTCSessionDescription(incomingCall.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket?.emit('answer-call', { to: incomingCall.from, answer });
    setIncomingCall(null);
    setCallActive(true);
    processIceQueue();
  };

  const endCall = () => {
    if (targetUserId) {
      socket?.emit('end-call', { to: targetUserId });
    }
    cleanup();
  };

  const cleanup = () => {
    if (peerConnection.current) {
      peerConnection.current.close();
      peerConnection.current = null;
    }
    setRemoteStream(null);
    setIsCalling(false);
    setIncomingCall(null);
    setCallActive(false);
    setTargetUserId(null);
  };

  useEffect(() => {
    if (!socket) return;

    socket.on('incoming-call', (data) => {
      setIncomingCall(data);
    });

    socket.on('call-answered', async ({ answer }) => {
      if (peerConnection.current) {
        await peerConnection.current.setRemoteDescription(new RTCSessionDescription(answer));
        setCallActive(true);
        setIsCalling(false);
        processIceQueue();
      }
    });

    socket.on('ice-candidate', async ({ candidate }) => {
      if (peerConnection.current && peerConnection.current.remoteDescription) {
        try {
          await peerConnection.current.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (e) {
          console.error('Error adding ice candidate', e);
        }
      } else {
        iceCandidateQueue.current.push(candidate);
      }
    });

    socket.on('call-ended', () => {
      cleanup();
    });

    return () => {
      socket.off('incoming-call');
      socket.off('call-answered');
      socket.off('ice-candidate');
      socket.off('call-ended');
    };
  }, [socket]);

  return {
    startCall,
    answerCall,
    endCall,
    remoteStream,
    isCalling,
    incomingCall,
    callActive,
    setIncomingCall
  };
}
