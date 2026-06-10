const express = require("express");
const socket = require("socket.io");
const multer = require("multer");
const path = require("path");
const http = require("http");
const db = require("./utils/jsonDB");

const app = express();
const server = http.createServer(app);
const io = socket(server);

/* ===============================
   MIDDLEWARE
================================ */

// Serve static files
app.use("/css", express.static(path.join(__dirname, "css")));
app.use("/js", express.static(path.join(__dirname, "js")));
app.use("/uploads", express.static(path.join(__dirname, "public/uploads")));
app.use("/", express.static(path.join(__dirname, "public")));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* ===============================
   FILE UPLOAD CONFIGURATION
================================ */

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "./public/uploads/"),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

// ✅ Fixed file filter
const fileFilter = (req, file, cb) => {
  const allowedExts = [".jpeg", ".jpg", ".png", ".gif", ".pdf", ".doc", ".docx", ".txt"];
  const ext = path.extname(file.originalname).toLowerCase();

  if (!allowedExts.includes(ext)) {
    return cb(new Error("Only images, PDF, DOC, DOCX and TXT files are allowed"));
  }

  // Log weird MIME types but allow them if the extension is valid
  const allowedMimes = [
    "image/jpeg",
    "image/png",
    "image/gif",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "application/octet-stream" // Accept fallback for txt/docx
  ];

  if (!allowedMimes.includes(file.mimetype)) {
    console.warn(`⚠️ Warning: Unrecognized MIME type ${file.mimetype}, allowing because extension is valid.`);
  }

  cb(null, true);
};

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter,
});

/* ===============================
   API ROUTES
================================ */

// User registration
app.post("/api/register", async (req, res) => {
  try {
    const { username, email } = req.body;
    if (await db.findUserByUsername(username)) {
      return res.status(400).json({ error: "Username already exists" });
    }
    const user = await db.addUser({ username, email });
    res.json({ success: true, user });
  } catch {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Create group
app.post("/api/group/create", async (req, res) => {
  try {
    const { groupName, creator } = req.body;
    if (await db.findGroupByName(groupName)) {
      return res.status(400).json({ error: "Group name already exists" });
    }
    const group = await db.createGroup({ name: groupName, creator });
    res.json({ success: true, group });
  } catch {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Join group
app.post("/api/group/join", async (req, res) => {
  try {
    const { groupName, username } = req.body;
    const group = await db.addUserToGroup(groupName, username);
    if (!group) return res.status(404).json({ error: "Group not found" });
    res.json({ success: true, group });
  } catch {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Load group messages
app.get("/api/messages/:groupName", async (req, res) => {
  try {
    const messages = await db.getGroupMessages(req.params.groupName);
    res.json({ success: true, messages });
  } catch {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Upload file
app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const { username, groupName } = req.body;
    const fileInfo = await db.saveFileInfo({
      filename: req.file.filename,
      originalname: req.file.originalname,
      path: `/uploads/${req.file.filename}`,
      size: req.file.size,
      uploader: username,
      groupName,
    });

    res.json({ success: true, file: fileInfo });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get group files
app.get("/api/files/:groupName", async (req, res) => {
  try {
    const files = await db.getGroupFiles(req.params.groupName);
    res.json({ success: true, files });
  } catch {
    res.status(500).json({ error: "Internal server error" });
  }
});

/* ===============================
   HTML ROUTES
================================ */
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public/index.html")));
app.get("/chat", (req, res) => res.sendFile(path.join(__dirname, "public/chat.html")));

/* ===============================
   SOCKET.IO
================================ */

const onlineUsers = new Map();

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-group", async ({ username, groupName }) => {
    socket.join(groupName);
    socket.username = username;
    socket.groupName = groupName;

    onlineUsers.set(socket.id, { username, groupName });
    updateOnlineUsers(groupName);

    const messages = await db.getGroupMessages(groupName);
    socket.emit("load-old-messages", messages);

    socket.to(groupName).emit("user-joined", {
      username,
      message: `${username} joined the group`,
      timestamp: new Date().toISOString(),
    });
  });

  socket.on("send-message", async ({ message, groupName, fileInfo, username }) => {
    const msgType = fileInfo ? "file" : "text";
    
    const savedMessage = await db.saveMessage({
        groupName,
        username: username || socket.username,
        message: message || (fileInfo ? `Shared ${fileInfo.originalname}` : ""),
        type: msgType,
        fileInfo: fileInfo || null, // ✅ ফাইল ইনফো যোগ করা
    });
    
    io.to(groupName).emit("receive-message", savedMessage);
});

  socket.on("share-file", async ({ fileInfo, groupName, username, message }) => {
    console.log("📁 File upload from client:", { username, fileInfo });
    
    const savedMessage = await db.saveMessage({
        groupName,
        username: username || socket.username,
        message: message || `Shared a file: ${fileInfo.originalname}`,
        type: "file",
        fileInfo: fileInfo, // ✅ এখানে fileInfo পাঠানো হচ্ছে
    });
    
    console.log("✅ Message saved with fileInfo:", savedMessage.fileInfo);
    io.to(groupName).emit("file-shared", savedMessage);
});

  socket.on("typing", (data) => {
    socket.to(data.groupName).emit("user-typing", { username: socket.username, isTyping: data.isTyping });
  });

  socket.on("disconnect", () => {
    const userInfo = onlineUsers.get(socket.id);
    if (userInfo) {
      onlineUsers.delete(socket.id);
      updateOnlineUsers(userInfo.groupName);
      socket.to(userInfo.groupName).emit("user-left", {
        username: userInfo.username,
        message: `${userInfo.username} left the group`,
        timestamp: new Date().toISOString(),
      });
    }
  });

  function updateOnlineUsers(groupName) {
    const users = Array.from(onlineUsers.values())
      .filter((u) => u.groupName === groupName)
      .map((u) => u.username);
    io.to(groupName).emit("update-online-users", [...new Set(users)]);
  }
});

/* ===============================
   START SERVER
================================ */

const PORT = process.env.PORT || 4008;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log("Data storage: ./data/ directory");
});
