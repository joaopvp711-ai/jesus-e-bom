import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import Database from "better-sqlite3";
import webpush from "web-push";

const db = new Database("anoncall.db");

// VAPID keys should be generated once and stored in .env
// For this demo, we'll generate them if not present or use defaults
const vapidKeys = webpush.generateVAPIDKeys();
webpush.setVapidDetails(
  'mailto:example@yourdomain.org',
  process.env.VAPID_PUBLIC_KEY || vapidKeys.publicKey,
  process.env.VAPID_PRIVATE_KEY || vapidKeys.privateKey
);

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    user_code TEXT UNIQUE NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    contact_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(contact_id) REFERENCES users(id),
    UNIQUE(user_id, contact_id)
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_private INTEGER DEFAULT 0,
    is_direct INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT DEFAULT 'text',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(room_id) REFERENCES rooms(id)
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    user_id TEXT PRIMARY KEY,
    subscription_json TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

// Migration: Ensure is_direct column exists
try {
  db.prepare("ALTER TABLE rooms ADD COLUMN is_direct INTEGER DEFAULT 0").run();
} catch (e) {}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  const PORT = 3000;

  // API Routes
  app.use(express.json());

  function generateUserCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Removed confusing chars like I, O, 0, 1
    let code = '';
    for (let i = 0; i < 6; i++) {
      if (i === 3) code += '-';
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  app.post("/api/users/register", (req, res) => {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: "Username required" });

    let userCode = generateUserCode();
    let attempts = 0;
    while (attempts < 10) {
      try {
        const id = uuidv4();
        db.prepare("INSERT INTO users (id, username, user_code) VALUES (?, ?, ?)").run(id, username, userCode);
        return res.json({ id, username, user_code: userCode });
      } catch (e: any) {
        if (e.message.includes("UNIQUE constraint failed: users.user_code")) {
          userCode = generateUserCode();
          attempts++;
        } else {
          throw e;
        }
      }
    }
    res.status(500).json({ error: "Failed to generate unique code" });
  });

  app.get("/api/users/search/:code", (req, res) => {
    const { code } = req.params;
    const user = db.prepare("SELECT id, username, user_code FROM users WHERE user_code = ?").get(code);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user);
  });

  app.get("/api/contacts/:userId", (req, res) => {
    const { userId } = req.params;
    const contacts = db.prepare(`
      SELECT u.id as contact_id, u.username as contact_name, u.user_code as contact_code 
      FROM contacts c 
      JOIN users u ON c.contact_id = u.id 
      WHERE c.user_id = ?
    `).all(userId);
    res.json(contacts);
  });

  app.post("/api/contacts/add", (req, res) => {
    const { userId, contactId } = req.body;
    try {
      db.prepare("INSERT INTO contacts (id, user_id, contact_id) VALUES (?, ?, ?)").run(uuidv4(), userId, contactId);
      res.json({ success: true });
    } catch (e: any) {
      if (e.message.includes("UNIQUE constraint failed")) {
        return res.status(400).json({ error: "Contact already added" });
      }
      res.status(500).json({ error: "Failed to add contact" });
    }
  });

  app.post("/api/rooms/direct", (req, res) => {
    const { user1Id, user2Id, user2Name } = req.body;
    
    // Deterministic ID for 1-on-1 chats
    const roomId = [user1Id, user2Id].sort().join("_");
    
    const existing = db.prepare("SELECT * FROM rooms WHERE id = ?").get(roomId);
    if (existing) {
      return res.json(existing);
    }
    
    db.prepare("INSERT INTO rooms (id, name, is_private, is_direct) VALUES (?, ?, 1, 1)")
      .run(roomId, `Chat with ${user2Name}`);
    
    res.json({ id: roomId, name: `Chat with ${user2Name}`, is_private: 1, is_direct: 1 });
  });

  app.get("/api/rooms/public", (req, res) => {
    const rooms = db.prepare("SELECT * FROM rooms WHERE is_private = 0 ORDER BY created_at DESC").all();
    res.json(rooms);
  });

  app.get("/api/notifications/vapid-public-key", (req, res) => {
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY || vapidKeys.publicKey });
  });

  app.post("/api/notifications/subscribe", (req, res) => {
    const { userId, subscription } = req.body;
    db.prepare("INSERT OR REPLACE INTO subscriptions (user_id, subscription_json) VALUES (?, ?)")
      .run(userId, JSON.stringify(subscription));
    res.status(201).json({});
  });

  app.post("/api/rooms", (req, res) => {
    const { name, isPrivate } = req.body;
    const id = uuidv4();
    db.prepare("INSERT INTO rooms (id, name, is_private) VALUES (?, ?, ?)").run(id, name, isPrivate ? 1 : 0);
    res.json({ id, name, isPrivate });
  });

  // Socket.io Logic
  const onlineUsers = new Map<string, string>(); // socketId -> userId

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    socket.on("register-user", (userId) => {
      onlineUsers.set(socket.id, userId);
      io.emit("online-users", Array.from(new Set(onlineUsers.values())));
    });

    socket.on("join-room", ({ roomId, username }) => {
      socket.join(roomId);
      socket.to(roomId).emit("user-joined", { userId: socket.id, username });
      
      // Send message history
      const messages = db.prepare("SELECT * FROM messages WHERE room_id = ? ORDER BY created_at ASC LIMIT 50").all(roomId);
      socket.emit("message-history", messages);
    });

    socket.on("send-message", (data) => {
      const { roomId, content, senderName, type } = data;
      const messageId = uuidv4();
      db.prepare("INSERT INTO messages (id, room_id, sender_id, sender_name, content, type) VALUES (?, ?, ?, ?, ?, ?)")
        .run(messageId, roomId, socket.id, senderName, content, type || 'text');
      
      io.to(roomId).emit("new-message", {
        id: messageId,
        room_id: roomId,
        sender_id: socket.id,
        sender_name: senderName,
        content,
        type: type || 'text',
        created_at: new Date().toISOString()
      });

      // Notify other users in the room
      const room = db.prepare("SELECT * FROM rooms WHERE id = ?").get(roomId);
      if (room && room.is_direct) {
        // Find the other user in a direct chat
        const userIds = roomId.split("_");
        const senderUserId = onlineUsers.get(socket.id);
        const recipientUserId = userIds.find(id => id !== senderUserId);
        
        if (recipientUserId) {
          const sub = db.prepare("SELECT subscription_json FROM subscriptions WHERE user_id = ?").get(recipientUserId);
          if (sub) {
            const pushSubscription = JSON.parse(sub.subscription_json);
            webpush.sendNotification(pushSubscription, JSON.stringify({
              title: `New message from ${senderName}`,
              body: type === 'audio' ? 'Sent a voice message' : content.substring(0, 100),
              url: `/`
            })).catch(err => console.error("Push error:", err));
          }
        }
      }
    });

    // WebRTC Signaling
    socket.on("call-user", ({ to, offer, fromName, type }) => {
      // Use socket.to(to) to broadcast to the room EXCEPT the sender
      socket.to(to).emit("incoming-call", { from: socket.id, offer, fromName, type });

      // Push notification for calls
      const recipientUserId = onlineUsers.get(to); // This assumes 'to' is a socket ID
      // Wait, in direct calls 'to' is the room ID? No, in App.tsx startCall(activeRoom!.id, ...)
      // Actually, in server.ts: socket.to(to).emit(...) where 'to' is roomId.
      // We need to notify the specific user.
      
      const room = db.prepare("SELECT * FROM rooms WHERE id = ?").get(to);
      if (room && room.is_direct) {
        const userIds = to.split("_");
        const senderUserId = onlineUsers.get(socket.id);
        const targetUserId = userIds.find(id => id !== senderUserId);
        
        if (targetUserId) {
          const sub = db.prepare("SELECT subscription_json FROM subscriptions WHERE user_id = ?").get(targetUserId);
          if (sub) {
            const pushSubscription = JSON.parse(sub.subscription_json);
            webpush.sendNotification(pushSubscription, JSON.stringify({
              title: `Incoming ${type} call`,
              body: `${fromName} is calling you...`,
              url: `/`,
              actions: [
                { action: 'answer', title: 'Answer' },
                { action: 'decline', title: 'Decline' }
              ]
            })).catch(err => console.error("Push error:", err));
          }
        }
      }
    });

    socket.on("answer-call", ({ to, answer }) => {
      // Send directly to the specific user who called
      io.to(to).emit("call-answered", { from: socket.id, answer });
    });

    socket.on("ice-candidate", ({ to, candidate }) => {
      io.to(to).emit("ice-candidate", { from: socket.id, candidate });
    });

    socket.on("end-call", ({ to }) => {
      io.to(to).emit("call-ended", { from: socket.id });
    });

    socket.on("disconnect", () => {
      console.log("User disconnected:", socket.id);
      onlineUsers.delete(socket.id);
      io.emit("online-users", Array.from(new Set(onlineUsers.values())));
      io.emit("user-disconnected", socket.id);
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
