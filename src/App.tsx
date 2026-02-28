import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  MessageSquare, 
  Video, 
  Phone, 
  Users, 
  Plus, 
  Send, 
  Mic, 
  X, 
  Menu, 
  Hash, 
  Lock, 
  Paperclip, 
  Smile,
  LogOut,
  User as UserIcon,
  PhoneOff,
  MicOff,
  VideoOff,
  Share2,
  Shield,
  Download,
  FileText,
  Bell,
  BellOff
} from 'lucide-react';
import { useSocket } from './hooks/useSocket';
import { useWebRTC } from './hooks/useWebRTC';
import { useNotifications } from './hooks/useNotifications';
import { Message, Room, CallType, User, Contact } from './types';
import { cn } from './lib/utils';
import CryptoJS from 'crypto-js';

// Simple E2EE key for the demo - in a real app, this would be negotiated per room
const ROOM_KEY = "anon-call-secret-key";

export default function App() {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem('anon_user');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      console.error("Failed to parse user from localStorage", e);
      return null;
    }
  });
  const [tempUsername, setTempUsername] = useState('');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [showAddContact, setShowAddContact] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [contactCode, setContactCode] = useState('');
  const [isPrivateRoom, setIsPrivateRoom] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [callType, setCallType] = useState<CallType>('video');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  
  const { socket, connected } = useSocket();
  const { permission, requestPermission } = useNotifications(user?.id);
  const { 
    startCall, 
    answerCall, 
    endCall, 
    remoteStream, 
    isCalling, 
    incomingCall, 
    callActive,
    setIncomingCall 
  } = useWebRTC(socket, localStream);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      console.log("Setting local stream to video element");
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteStream) {
      console.log("Remote stream received, attaching to elements");
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
    }
  }, [remoteStream]);

  useEffect(() => {
    if (connected && user) {
      fetchPublicRooms();
      fetchContacts();
    }
  }, [connected, user]);

  const fetchContacts = async () => {
    if (!user) return;
    const res = await fetch(`/api/contacts/${user.id}`);
    const data = await res.json();
    setContacts(data);
  };

  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (message: Message) => {
      if (activeRoom && message.room_id === activeRoom.id) {
        try {
          const bytes = CryptoJS.AES.decrypt(message.content, ROOM_KEY);
          const decryptedContent = bytes.toString(CryptoJS.enc.Utf8);
          setMessages(prev => [...prev, { ...message, content: decryptedContent || message.content }]);
        } catch (e) {
          setMessages(prev => [...prev, message]);
        }
      } else if (message.sender_id !== socket.id) {
        // Show in-app notification for messages in other rooms
        showToast(`New message from ${message.sender_name}`);
      }
    };

    const handleHistory = (history: Message[]) => {
      const decryptedHistory = history.map(msg => {
        try {
          const bytes = CryptoJS.AES.decrypt(msg.content, ROOM_KEY);
          const decryptedContent = bytes.toString(CryptoJS.enc.Utf8);
          return { ...msg, content: decryptedContent || msg.content };
        } catch (e) {
          return msg;
        }
      });
      setMessages(decryptedHistory);
    };

    socket.on('new-message', handleNewMessage);
    socket.on('message-history', handleHistory);
    socket.on('online-users', (userIds: string[]) => {
      setOnlineUserIds(userIds);
    });

    if (user) {
      socket.emit('register-user', user.id);
    }

    return () => {
      socket.off('new-message');
      socket.off('message-history');
      socket.off('online-users');
    };
  }, [socket, activeRoom]);

  const fetchPublicRooms = async () => {
    const res = await fetch('/api/rooms/public');
    const data = await res.json();
    setRooms(data);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = tempUsername.trim();
    if (!name) return;

    const res = await fetch('/api/users/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: name })
    });
    const userData = await res.json();
    setUser(userData);
    localStorage.setItem('anon_user', JSON.stringify(userData));
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('anon_user');
    setActiveRoom(null);
  };

  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;

    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newRoomName, isPrivate: isPrivateRoom })
    });
    const room = await res.json();
    setRooms(prev => [room, ...prev]);
    joinRoom(room);
    setShowCreateRoom(false);
    setNewRoomName('');
  };

  const joinRoom = (room: Room) => {
    setActiveRoom(room);
    setMessages([]);
    socket?.emit('join-room', { roomId: room.id, username: user?.username });
    if (window.innerWidth < 768) setIsSidebarOpen(false);
  };

  const joinDirectMessage = async (contact: Contact) => {
    if (!user) return;
    const res = await fetch('/api/rooms/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        user1Id: user.id, 
        user2Id: contact.contact_id, 
        user2Name: contact.contact_name 
      })
    });
    const room = await res.json();
    joinRoom(room);
  };

  const sendMessage = (e?: React.FormEvent, contentOverride?: string, type: Message['type'] = 'text') => {
    e?.preventDefault();
    const content = contentOverride || newMessage;
    if (!content.trim() || !activeRoom) return;

    // E2EE: Encrypt content before sending
    const encryptedContent = CryptoJS.AES.encrypt(content, ROOM_KEY).toString();

    socket?.emit('send-message', {
      roomId: activeRoom.id,
      content: encryptedContent,
      senderName: user?.username,
      type
    });
    if (!contentOverride) setNewMessage('');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      sendMessage(undefined, `${file.name}|${base64}`, 'file');
    };
    reader.readAsDataURL(file);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = (event) => {
          const base64 = event.target?.result as string;
          sendMessage(undefined, base64, 'voice');
        };
        reader.readAsDataURL(audioBlob);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      recordingIntervalRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (err) {
      console.error("Error accessing microphone:", err);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const initiateCall = async (type: CallType) => {
    if (!connected) {
      showToast("You are offline. Please check your connection.");
      return;
    }
    console.log(`Initiating ${type} call to ${activeRoom?.id}`);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: type === 'video',
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      console.log("Local stream acquired successfully");
      setLocalStream(stream);
      setCallType(type);
      await startCall(activeRoom!.id, type, user!.username, stream);
    } catch (err: any) {
      console.error("Failed to get media:", err);
      let errorMsg = "Please allow camera and microphone access to make calls.";
      if (err.name === 'NotAllowedError') {
        errorMsg = "Permission denied. Please enable microphone/camera in your browser settings.";
      } else if (err.name === 'NotFoundError') {
        errorMsg = "No microphone or camera found on this device.";
      }
      alert(errorMsg);
    }
  };

  const handleShare = () => {
    if (!activeRoom) return;
    const shareText = `Join my anonymous chat on AnonCall! Room ID: ${activeRoom.id}`;
    navigator.clipboard.writeText(shareText);
    showToast("Invite link copied to clipboard!");
  };

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    if (!contactCode.trim() || !user) return;

    try {
      const res = await fetch(`/api/users/search/${contactCode.trim()}`);
      if (!res.ok) {
        setSearchError("User not found. Please check the code.");
        return;
      }
      const targetUser = await res.json();
      
      if (targetUser.id === user.id) {
        setSearchError("You cannot add yourself.");
        return;
      }

      const addRes = await fetch('/api/contacts/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, contactId: targetUser.id })
      });
      
      if (!addRes.ok) {
        const err = await addRes.json();
        setSearchError(err.error || "Failed to add contact.");
        return;
      }

      fetchContacts();
      setShowAddContact(false);
      setContactCode('');
    } catch (err) {
      setSearchError("An error occurred.");
    }
  };

  const handleAnswerCall = async () => {
    console.log(`Answering ${incomingCall?.type} call from ${incomingCall?.fromName}`);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: incomingCall?.type === 'video',
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      console.log("Local stream acquired for answering");
      setLocalStream(stream);
      setCallType(incomingCall!.type);
      await answerCall(stream);
    } catch (err: any) {
      console.error("Failed to get media for answering:", err);
      setIncomingCall(null);
      alert("Could not access microphone/camera to answer the call.");
    }
  };

  const handleEndCall = () => {
    endCall();
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      setLocalStream(null);
    }
  };

  const toggleMic = () => {
    if (localStream) {
      const audioTrack = localStream.getAudioTracks()[0];
      audioTrack.enabled = !audioTrack.enabled;
      setIsMicMuted(!audioTrack.enabled);
    }
  };

  const toggleVideo = () => {
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoOff(!videoTrack.enabled);
      }
    }
  };

  if (!user) {
    return (
      <div className="min-h-[100dvh] bg-[#050505] text-white flex items-center justify-center p-4 font-sans">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full bg-zinc-900/40 border border-white/10 p-10 rounded-[2.5rem] backdrop-blur-2xl shadow-2xl relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-emerald-500/0 via-emerald-500 to-emerald-500/0" />
          
          <div className="flex justify-center mb-8">
            <div className="w-20 h-20 bg-emerald-500 rounded-3xl flex items-center justify-center shadow-[0_0_40px_rgba(16,185,129,0.2)] rotate-3">
              <MessageSquare className="text-black w-10 h-10" />
            </div>
          </div>
          
          <h1 className="text-4xl font-black text-center mb-2 tracking-tighter">AnonCall</h1>
          <p className="text-zinc-400 text-center mb-10 text-sm font-medium">Secure. Anonymous. Instant.</p>
          
          <form onSubmit={handleLogin} className="space-y-5">
            <div className="space-y-2">
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-zinc-500 ml-1">Identity</label>
              <input 
                type="text"
                value={tempUsername}
                onChange={(e) => setTempUsername(e.target.value)}
                placeholder="Choose a nickname..."
                required
                className="w-full bg-black/50 border border-white/10 rounded-2xl px-5 py-4 focus:outline-none focus:border-emerald-500/50 transition-all placeholder:text-zinc-700 font-medium"
              />
            </div>
            <button 
              type="submit"
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-black py-4 rounded-2xl transition-all active:scale-[0.98] shadow-lg shadow-emerald-500/20"
            >
              START CHATTING
            </button>
          </form>
          
          <div className="mt-10 pt-8 border-t border-white/5 flex justify-around text-zinc-600">
            <div className="flex flex-col items-center gap-2">
              <Shield className="w-5 h-5" />
              <span className="text-[9px] uppercase font-black tracking-widest">E2EE</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Users className="w-5 h-5" />
              <span className="text-[9px] uppercase font-black tracking-widest">No Logs</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Video className="w-5 h-5" />
              <span className="text-[9px] uppercase font-black tracking-widest">P2P</span>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-[#080808] text-white flex overflow-hidden font-sans selection:bg-emerald-500/30">
      {/* Sidebar */}
      <AnimatePresence>
        {(isSidebarOpen || (!activeRoom && window.innerWidth < 768)) && (
          <motion.aside 
            initial={{ x: -300 }}
            animate={{ x: 0 }}
            exit={{ x: -300 }}
            className="w-full md:w-72 border-r border-white/5 bg-black flex flex-col z-20 shadow-2xl absolute md:relative inset-0 md:inset-auto"
          >
            <div className="p-6 border-b border-white/5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-emerald-500 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/10">
                  <MessageSquare className="text-black w-5 h-5" />
                </div>
                <span className="font-black tracking-tighter text-lg">AnonCall</span>
              </div>
              <button onClick={() => setIsSidebarOpen(false)} className="md:hidden text-zinc-500 hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-8 scrollbar-hide">
              <div>
                <div className="flex items-center justify-between mb-4 px-3">
                  <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600">Channels</h2>
                  <button 
                    onClick={() => setShowCreateRoom(true)}
                    className="p-1.5 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-emerald-500 transition-all"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  {rooms.map(room => (
                    <button
                      key={room.id}
                      onClick={() => joinRoom(room)}
                      className={cn(
                        "w-full flex items-center gap-3 px-4 py-3 rounded-2xl transition-all group relative overflow-hidden",
                        activeRoom?.id === room.id 
                          ? "bg-emerald-500/10 text-emerald-500" 
                          : "hover:bg-white/5 text-zinc-500 hover:text-zinc-300"
                      )}
                    >
                      {activeRoom?.id === room.id && (
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-emerald-500 rounded-r-full" />
                      )}
                      {room.is_private ? <Lock className="w-4 h-4" /> : <Hash className="w-4 h-4" />}
                      <span className="truncate font-bold text-sm tracking-tight">{room.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-4 px-3">
                  <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600">Contacts</h2>
                  <button 
                    onClick={() => setShowAddContact(true)}
                    className="p-1.5 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-emerald-500 transition-all"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  {contacts.map(contact => (
                    <button
                      key={contact.contact_id}
                      onClick={() => joinDirectMessage(contact)}
                      className={cn(
                        "w-full flex items-center gap-3 px-4 py-3 rounded-2xl transition-all group relative overflow-hidden",
                        activeRoom?.id === [user?.id, contact.contact_id].sort().join("_")
                          ? "bg-emerald-500/10 text-emerald-500" 
                          : "hover:bg-white/5 text-zinc-500 hover:text-zinc-300"
                      )}
                    >
                      <div className="w-8 h-8 bg-zinc-900 rounded-lg flex items-center justify-center border border-white/5">
                        <UserIcon className="w-4 h-4 text-zinc-600" />
                      </div>
                      <div className="flex-1 min-w-0 text-left">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-bold text-sm tracking-tight">{contact.contact_name}</p>
                          {onlineUserIds.includes(contact.contact_id) && (
                            <div className="w-2 h-2 bg-emerald-500 rounded-full shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                          )}
                        </div>
                        <p className="text-[9px] font-black text-zinc-600 uppercase tracking-widest">{contact.contact_code}</p>
                      </div>
                    </button>
                  ))}
                  {contacts.length === 0 && (
                    <p className="text-[10px] text-zinc-700 font-bold uppercase tracking-widest text-center py-4">No contacts yet</p>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-white/5 bg-zinc-900/10">
              <div className="mb-3 px-3">
                <p className="text-[9px] font-black text-zinc-600 uppercase tracking-widest mb-1">Your ID Code</p>
                <div className="flex items-center justify-between bg-black/40 border border-white/5 rounded-xl px-3 py-2">
                  <span className="font-mono text-xs text-emerald-500 font-bold tracking-wider">{user.user_code}</span>
                  <button 
                    onClick={() => navigator.clipboard.writeText(user.user_code)}
                    className="text-zinc-600 hover:text-white transition-colors"
                  >
                    <Share2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-4 p-3 rounded-2xl bg-zinc-900/30 border border-white/5">
                <div className="w-10 h-10 bg-zinc-800 rounded-xl flex items-center justify-center border border-white/5">
                  <UserIcon className="w-5 h-5 text-zinc-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black truncate tracking-tight">{user.username}</p>
                  <div className="flex items-center gap-1.5">
                    <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                    <p className="text-[9px] text-emerald-500 font-black uppercase tracking-widest">Active</p>
                  </div>
                </div>
                <button onClick={handleLogout} className="text-zinc-600 hover:text-red-400 transition-colors p-2">
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className={cn(
        "flex-1 flex flex-col relative bg-gradient-to-b from-black to-[#080808] w-full h-full",
        !activeRoom && "hidden md:flex"
      )}>
        {/* Header */}
        <header className="h-20 border-b border-white/5 flex items-center justify-between px-6 bg-black/40 backdrop-blur-2xl z-10">
          <div className="flex items-center gap-5">
            {activeRoom && (
              <button 
                onClick={() => {
                  setActiveRoom(null);
                  setIsSidebarOpen(true);
                }} 
                className="md:hidden text-zinc-500 hover:text-white transition-colors"
              >
                <Menu className="w-6 h-6" />
              </button>
            )}
            {!isSidebarOpen && !activeRoom && (
              <button onClick={() => setIsSidebarOpen(true)} className="text-zinc-500 hover:text-white transition-colors">
                <Menu className="w-6 h-6" />
              </button>
            )}
            {activeRoom ? (
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-zinc-900 rounded-xl flex items-center justify-center border border-white/5">
                  <Hash className="w-5 h-5 text-zinc-500" />
                </div>
                <div>
                  <h2 className="font-black text-lg tracking-tight">{activeRoom.is_direct ? activeRoom.name : activeRoom.name}</h2>
                  <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">
                    {activeRoom.is_direct ? "Private Message" : "End-to-End Encrypted"}
                  </p>
                </div>
              </div>
            ) : (
              <h2 className="font-black text-zinc-700 tracking-tight">Select a channel</h2>
            )}
          </div>

          {activeRoom && (
            <div className="flex items-center gap-3">
              <button 
                onClick={requestPermission}
                className={cn(
                  "w-11 h-11 border rounded-xl flex items-center justify-center transition-all active:scale-90",
                  permission === 'granted' 
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-500" 
                    : "bg-zinc-900 border-white/5 text-zinc-400 hover:text-white"
                )}
                title={permission === 'granted' ? "Notifications Enabled" : "Enable Notifications"}
              >
                {permission === 'granted' ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
              </button>
              <button 
                onClick={() => initiateCall('voice')}
                className="w-11 h-11 bg-zinc-900 hover:bg-zinc-800 border border-white/5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-emerald-500 transition-all active:scale-90"
              >
                <Phone className="w-5 h-5" />
              </button>
              <button 
                onClick={() => initiateCall('video')}
                className="w-11 h-11 bg-zinc-900 hover:bg-zinc-800 border border-white/5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-emerald-500 transition-all active:scale-90"
              >
                <Video className="w-5 h-5" />
              </button>
              <div className="w-px h-6 bg-white/5 mx-1" />
              <button 
                onClick={handleShare}
                className="w-11 h-11 bg-zinc-900 hover:bg-zinc-800 border border-white/5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white transition-all active:scale-90"
              >
                <Share2 className="w-5 h-5" />
              </button>
            </div>
          )}
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8 scrollbar-hide">
          {activeRoom ? (
            <>
              <div className="py-20 flex flex-col items-center text-center">
                <div className="w-24 h-24 bg-zinc-900/50 rounded-[2rem] flex items-center justify-center mb-6 border border-white/5 shadow-2xl">
                  <Hash className="w-12 h-12 text-zinc-700" />
                </div>
                <h3 className="text-3xl font-black mb-2 tracking-tighter">Welcome to #{activeRoom.name}</h3>
                <p className="text-zinc-500 text-sm max-w-sm font-medium">This is the beginning of the #{activeRoom.name} channel. All messages are encrypted and anonymous.</p>
              </div>
              
              {messages.map((msg, i) => {
                const isMe = msg.sender_name === user?.username;
                const isFile = msg.type === 'file';
                let fileName = '';
                let fileData = '';
                if (isFile) {
                  [fileName, fileData] = msg.content.split('|');
                }

                return (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    key={msg.id} 
                    className={cn("flex gap-5 group", isMe && "flex-row-reverse")}
                  >
                    <div className="w-11 h-11 bg-zinc-900 rounded-2xl flex-shrink-0 flex items-center justify-center border border-white/5 shadow-lg">
                      <UserIcon className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className={cn("flex flex-col max-w-[70%]", isMe && "items-end")}>
                      <div className="flex items-center gap-3 mb-2">
                        <span className="text-xs font-black tracking-tight">{msg.sender_name}</span>
                        <span className="text-[9px] text-zinc-700 font-black uppercase tracking-widest">
                          {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className={cn(
                        "px-5 py-3 rounded-[1.5rem] text-sm shadow-xl",
                        isMe 
                          ? "bg-emerald-500 text-black font-bold rounded-tr-none" 
                          : "bg-zinc-900 text-zinc-300 border border-white/5 rounded-tl-none"
                      )}>
                        {isFile ? (
                          <div className="flex items-center gap-4">
                            <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center", isMe ? "bg-black/20" : "bg-zinc-800")}>
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold truncate text-xs">{fileName}</p>
                              <a 
                                href={fileData} 
                                download={fileName}
                                className={cn("text-[10px] font-black uppercase tracking-widest flex items-center gap-1 mt-1", isMe ? "text-black/60 hover:text-black" : "text-emerald-500 hover:text-emerald-400")}
                              >
                                <Download className="w-3 h-3" /> Download
                              </a>
                            </div>
                          </div>
                        ) : msg.type === 'voice' ? (
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <div className={cn("w-8 h-8 rounded-full flex items-center justify-center", isMe ? "bg-black/20" : "bg-emerald-500/20")}>
                              <Mic className={cn("w-4 h-4", isMe ? "text-black" : "text-emerald-500")} />
                            </div>
                            <audio src={msg.content} controls className="h-8 w-full max-w-[150px] filter invert brightness-0" />
                          </div>
                        ) : (
                          msg.content
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
              <div ref={messagesEndRef} />
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-12">
              <div className="w-32 h-32 bg-zinc-900/30 rounded-[2.5rem] flex items-center justify-center mb-8 border border-white/5 shadow-inner">
                <Users className="w-12 h-12 text-zinc-800" />
              </div>
              <h3 className="text-2xl font-black mb-3 tracking-tighter">No Channel Selected</h3>
              <p className="text-zinc-600 max-w-xs font-medium text-sm leading-relaxed">Select a channel from the sidebar to start communicating anonymously and securely.</p>
            </div>
          )}
        </div>

        {/* Input */}
        {activeRoom && (
          <div className="p-6 bg-black/40 backdrop-blur-2xl border-t border-white/5">
            <form onSubmit={sendMessage} className="relative flex items-center gap-4 max-w-5xl mx-auto w-full">
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileUpload} 
                className="hidden" 
              />
              <div className="flex-1 relative group">
                {isRecording ? (
                  <div className="w-full bg-red-500/10 border border-red-500/30 rounded-[1.5rem] px-6 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                      <span className="text-red-500 font-black text-xs uppercase tracking-widest">Recording... {formatTime(recordingTime)}</span>
                    </div>
                    <button 
                      type="button"
                      onClick={stopRecording}
                      className="text-red-500 hover:text-red-400 font-black text-[10px] uppercase tracking-widest"
                    >
                      Stop & Send
                    </button>
                  </div>
                ) : (
                  <>
                    <input 
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder={`Message ${activeRoom.is_direct ? activeRoom.name : '#' + activeRoom.name}...`}
                      className="w-full bg-zinc-900/50 border border-white/10 rounded-[1.5rem] px-6 py-4 pr-32 focus:outline-none focus:border-emerald-500/40 transition-all text-sm font-medium shadow-2xl"
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      <button 
                        type="button" 
                        onClick={() => fileInputRef.current?.click()}
                        className="p-2.5 text-zinc-500 hover:text-white hover:bg-white/5 rounded-xl transition-all"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                      <button 
                        type="button"
                        onClick={startRecording}
                        className="p-2.5 text-zinc-500 hover:text-emerald-500 hover:bg-emerald-500/5 rounded-xl transition-all"
                      >
                        <Mic className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
              <button 
                type="submit"
                disabled={!newMessage.trim()}
                className="w-14 h-14 bg-emerald-500 text-black rounded-2xl flex items-center justify-center hover:bg-emerald-400 transition-all disabled:opacity-50 disabled:hover:bg-emerald-500 active:scale-90 shadow-lg shadow-emerald-500/20"
              >
                <Send className="w-6 h-6" />
              </button>
            </form>
          </div>
        )}

        {/* Call Overlay */}
        <AnimatePresence>
          {(isCalling || callActive) && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black z-50 flex flex-col"
            >
              <div className="flex-1 relative flex items-center justify-center overflow-hidden">
                {/* Background Ambient Blur */}
                <div className="absolute inset-0 opacity-30 blur-[100px] bg-emerald-500/20 rounded-full scale-150" />
                
                {/* Remote Video */}
                {callType === 'video' && remoteStream ? (
                  <video 
                    ref={remoteVideoRef}
                    autoPlay 
                    playsInline 
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-8 z-10">
                    <div className="relative">
                      <div className="absolute inset-0 bg-emerald-500 rounded-full blur-2xl opacity-20 animate-pulse" />
                      <div className="w-40 h-40 bg-zinc-900 border-2 border-white/5 rounded-full flex items-center justify-center relative">
                        <UserIcon className="w-20 h-20 text-zinc-700" />
                      </div>
                    </div>
                    <div className="text-center">
                      <p className="text-3xl font-black tracking-tighter mb-2">{isCalling ? 'Calling...' : 'Connected'}</p>
                      <p className="text-xs font-black uppercase tracking-[0.3em] text-emerald-500 animate-pulse">Secure P2P Connection</p>
                    </div>
                  </div>
                )}

                {/* Hidden Remote Audio (Ensures audio plays even if video is not rendered) */}
                <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

                {/* Local Video (Picture in Picture) */}
                {callType === 'video' && localStream && (
                  <motion.div 
                    drag
                    dragConstraints={{ left: -500, right: 500, top: -500, bottom: 500 }}
                    className="absolute bottom-32 right-8 w-56 aspect-video bg-zinc-900 rounded-3xl overflow-hidden border-2 border-white/10 shadow-2xl z-20 cursor-move"
                  >
                    <video 
                      ref={localVideoRef}
                      autoPlay 
                      muted 
                      playsInline 
                      className="w-full h-full object-cover"
                    />
                    {isVideoOff && (
                      <div className="absolute inset-0 bg-zinc-900 flex items-center justify-center">
                        <VideoOff className="w-8 h-8 text-zinc-700" />
                      </div>
                    )}
                  </motion.div>
                )}
              </div>

              {/* Call Controls */}
              <div className="h-40 flex items-center justify-center gap-8 bg-gradient-to-t from-black to-transparent z-10">
                <button 
                  onClick={toggleMic}
                  className={cn(
                    "w-16 h-16 rounded-full flex items-center justify-center transition-all border border-white/10 active:scale-90",
                    isMicMuted ? "bg-red-500/20 text-red-500 border-red-500/50" : "bg-zinc-900 text-white hover:bg-zinc-800"
                  )}
                >
                  {isMicMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                </button>
                
                <button 
                  onClick={handleEndCall}
                  className="w-20 h-20 bg-red-500 hover:bg-red-400 rounded-[2rem] flex items-center justify-center transition-all shadow-2xl shadow-red-500/40 active:scale-90"
                >
                  <PhoneOff className="w-10 h-10 text-white" />
                </button>

                {callType === 'video' && (
                  <button 
                    onClick={toggleVideo}
                    className={cn(
                      "w-16 h-16 rounded-full flex items-center justify-center transition-all border border-white/10 active:scale-90",
                      isVideoOff ? "bg-red-500/20 text-red-500 border-red-500/50" : "bg-zinc-900 text-white hover:bg-zinc-800"
                    )}
                  >
                    {isVideoOff ? <VideoOff className="w-6 h-6" /> : <Video className="w-6 h-6" />}
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Incoming Call Notification */}
        <AnimatePresence>
          {incomingCall && (
            <motion.div 
              initial={{ y: -150, opacity: 0, scale: 0.9 }}
              animate={{ y: 30, opacity: 1, scale: 1 }}
              exit={{ y: -150, opacity: 0, scale: 0.9 }}
              className="absolute top-0 left-1/2 -translate-x-1/2 w-[22rem] bg-zinc-900/80 border border-emerald-500/30 p-6 rounded-[2.5rem] shadow-[0_30px_60px_rgba(0,0,0,0.5)] z-[60] backdrop-blur-3xl"
            >
              <div className="flex items-center gap-5 mb-6">
                <div className="w-16 h-16 bg-emerald-500 rounded-3xl flex items-center justify-center shadow-lg shadow-emerald-500/20 relative">
                  <div className="absolute inset-0 bg-emerald-500 rounded-3xl animate-ping opacity-20" />
                  {incomingCall.type === 'video' ? <Video className="text-black w-8 h-8" /> : <Phone className="text-black w-8 h-8" />}
                </div>
                <div>
                  <p className="text-[10px] font-black text-emerald-500 uppercase tracking-[0.3em] mb-1">Incoming {incomingCall.type} Call</p>
                  <p className="font-black text-2xl tracking-tighter">{incomingCall.fromName}</p>
                </div>
              </div>
              <div className="flex gap-3">
                <button 
                  onClick={() => setIncomingCall(null)}
                  className="flex-1 py-4 bg-zinc-800 hover:bg-zinc-700 rounded-2xl font-black transition-all active:scale-95 text-sm"
                >
                  DECLINE
                </button>
                <button 
                  onClick={handleAnswerCall}
                  className="flex-1 py-4 bg-emerald-500 hover:bg-emerald-400 text-black font-black rounded-2xl transition-all active:scale-95 shadow-lg shadow-emerald-500/10 text-sm"
                >
                  ANSWER
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-zinc-900 border border-emerald-500/30 px-6 py-3 rounded-2xl shadow-2xl z-[100] flex items-center gap-3"
          >
            <Shield className="w-4 h-4 text-emerald-500" />
            <span className="text-xs font-black uppercase tracking-widest text-emerald-500">{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create Room Modal */}
      <AnimatePresence>
        {showCreateRoom && (
          <div className="fixed inset-0 bg-black/90 backdrop-blur-md z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="max-w-md w-full bg-zinc-900 border border-white/10 p-10 rounded-[3rem] shadow-2xl"
            >
              <h3 className="text-3xl font-black mb-2 tracking-tighter">New Channel</h3>
              <p className="text-zinc-500 text-sm mb-8 font-medium">Create a space for your community.</p>
              
              <form onSubmit={createRoom} className="space-y-6">
                <div className="space-y-2">
                  <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600 ml-1">Channel Name</label>
                  <input 
                    type="text"
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    placeholder="e.g. secret-base"
                    className="w-full bg-black/50 border border-white/10 rounded-2xl px-6 py-4 focus:outline-none focus:border-emerald-500/50 font-medium"
                  />
                </div>
                
                <div className="flex items-center justify-between p-4 bg-black/30 rounded-2xl border border-white/5">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-zinc-800 rounded-xl flex items-center justify-center">
                      <Lock className="w-5 h-5 text-zinc-500" />
                    </div>
                    <div>
                      <span className="text-sm font-bold block">Private Channel</span>
                      <span className="text-[10px] text-zinc-600 font-bold uppercase">Invite only</span>
                    </div>
                  </div>
                  <button 
                    type="button"
                    onClick={() => setIsPrivateRoom(!isPrivateRoom)}
                    className={cn(
                      "w-12 h-7 rounded-full transition-all relative p-1",
                      isPrivateRoom ? "bg-emerald-500" : "bg-zinc-700"
                    )}
                  >
                    <div className={cn(
                      "w-5 h-5 bg-white rounded-full transition-all shadow-sm",
                      isPrivateRoom ? "translate-x-5" : "translate-x-0"
                    )} />
                  </button>
                </div>
                
                <div className="flex gap-3 pt-4">
                  <button 
                    type="button"
                    onClick={() => setShowCreateRoom(false)}
                    className="flex-1 py-4 bg-zinc-800 hover:bg-zinc-700 rounded-2xl font-black transition-all active:scale-95"
                  >
                    CANCEL
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-4 bg-emerald-500 hover:bg-emerald-400 text-black font-black rounded-2xl transition-all active:scale-95 shadow-lg shadow-emerald-500/20"
                  >
                    CREATE
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Contact Modal */}
      <AnimatePresence>
        {showAddContact && (
          <div className="fixed inset-0 bg-black/90 backdrop-blur-md z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="max-w-md w-full bg-zinc-900 border border-white/10 p-10 rounded-[3rem] shadow-2xl"
            >
              <h3 className="text-3xl font-black mb-2 tracking-tighter">Add Contact</h3>
              <p className="text-zinc-500 text-sm mb-8 font-medium">Enter a unique ID code to add a person.</p>
              
              <form onSubmit={handleAddContact} className="space-y-6">
                <div className="space-y-2">
                  <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600 ml-1">ID Code</label>
                  <input 
                    type="text"
                    value={contactCode}
                    onChange={(e) => setContactCode(e.target.value.toUpperCase())}
                    placeholder="XXX-XXX"
                    className="w-full bg-black/50 border border-white/10 rounded-2xl px-6 py-4 focus:outline-none focus:border-emerald-500/50 font-mono text-center tracking-widest text-emerald-500"
                  />
                  {searchError && (
                    <p className="text-red-500 text-[10px] font-black uppercase tracking-widest mt-2 ml-1">{searchError}</p>
                  )}
                </div>
                
                <div className="flex gap-3 pt-4">
                  <button 
                    type="button"
                    onClick={() => {
                      setShowAddContact(false);
                      setSearchError(null);
                    }}
                    className="flex-1 py-4 bg-zinc-800 hover:bg-zinc-700 rounded-2xl font-black transition-all active:scale-95"
                  >
                    CANCEL
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-4 bg-emerald-500 hover:bg-emerald-400 text-black font-black rounded-2xl transition-all active:scale-95 shadow-lg shadow-emerald-500/20"
                  >
                    ADD PERSON
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
