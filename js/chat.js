$(document).ready(function () {
  // ==================== INITIALIZATION ====================
  const urlParams = new URLSearchParams(window.location.search);

  let username = urlParams.get("username") || localStorage.getItem("chat_username");
  let groupName = urlParams.get("group") || localStorage.getItem("chat_group");
  let avatarColor = urlParams.get("color") || localStorage.getItem("chat_avatar_color") || "#3498db";

  if (!username || !groupName) {
    alert("User or group information not found. Please login first.");
    window.location.href = "/";
    return;
  }

  localStorage.setItem("chat_username", username);
  localStorage.setItem("chat_group", groupName);
  localStorage.setItem("chat_avatar_color", avatarColor);

  $("#group-title, #current-group").text(groupName);

  const socket = io();
  let selectedFiles = [];
  let typingTimeout = null;
  const renderedMessages = new Set();
  const sharedFilesSet = new Set();

  // ==================== SOCKET EVENTS ====================
  socket.on("connect", () => {
    socket.emit("join-group", { username, groupName });
    loadSharedFiles();
  });

  socket.on("load-old-messages", msgs => {
    msgs.forEach(m => {
      if (m.clientMessageId) renderedMessages.add(m.clientMessageId);
      displayMessageOrFile(m);
    });
    scrollToBottom();
  });

  socket.on("receive-message", msg => {
    if (msg.clientMessageId && renderedMessages.has(msg.clientMessageId)) return;
    if (msg.clientMessageId) renderedMessages.add(msg.clientMessageId);

    displayMessageOrFile(msg);
    scrollToBottom();
  });

  socket.on("shared-folder-update", addToSharedFolder);
  socket.on("user-joined", displaySystemMessage);
  socket.on("user-left", displaySystemMessage);
  socket.on("update-online-users", updateOnlineUsers);
  socket.on("user-typing", showTypingIndicator);
  socket.on("chat-cleared", () => {
    $("#chat-messages").empty();
    renderedMessages.clear();
    $("#file-preview").empty();
    showNotification("Chat history cleared", "info");
  });

  socket.on("disconnect", () =>
    showNotification("Disconnected from server", "error")
  );

  // ==================== UI EVENTS ====================
  $("#send-btn").click(sendMessage);

  $("#leave-group").click(() => {
    socket.emit("leave-group", { username, groupName });
    socket.disconnect();
    localStorage.removeItem("chat_group");
    window.location.href = "/";
  });

  $("#clear-chat").click(() => {
    if (confirm("Are you sure you want to delete all chat messages?")) {
      socket.emit("clear-chat", { groupName });
    }
  });

  $("#message-input").keydown(e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  $("#message-input").on("input", () => {
    socket.emit("typing", { username, groupName, isTyping: true });

    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      socket.emit("typing", { username, groupName, isTyping: false });
    }, 1000);
  });

  $("#file-upload-btn").click(() => $("#file-input").click());

  $("#file-input").change(e => {
    [...e.target.files].forEach(f => {
      if (f.size <= 10 * 1024 * 1024) selectedFiles.push(f);
      else showNotification(`${f.name} is too large`, "error");
    });
    displayFilePreview();
    e.target.value = "";
  });

  $(document).on("click", ".remove-file", e =>
    removeFile($(e.target).data("index"))
  );

  $(document).on("click", ".chat-img-thumb", function () {
    let modal = $("#image-modal");
    if (modal.length) modal.remove();

    $("body").append(`
      <div id="image-modal">
        <img src="${this.src}" class="modal-img"/>
      </div>
    `);

    $("#image-modal").click(() => $("#image-modal").remove());
  });

  // ==================== FUNCTIONS ====================
  async function sendMessage() {
    const text = $("#message-input").val().trim();
    if (!text && !selectedFiles.length) return;

    if (text) {
      emitMessage({ message: text });
      $("#message-input").val("");
    }

    if (selectedFiles.length) {
      await uploadFiles();
    }
  }

  function emitMessage(extra) {
    socket.emit("send-message", {
      username,
      groupName,
      ...extra,
      timestamp: new Date().toISOString(),
      clientMessageId: crypto.randomUUID(),
    });
  }

  async function uploadFiles() {
    for (const file of selectedFiles) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("username", username);
      fd.append("groupName", groupName);

      const res = await fetch("/api/upload", { method: "POST", body: fd });
      if (!res.ok) {
        showNotification("File upload failed", "error");
        continue;
      }

      const data = await res.json();
      if (data.success) {
        emitMessage({
          message: $("#message-input").val().trim() || "Shared a file",
          fileInfo: data.file,
        });
      }
    }

    selectedFiles = [];
    $("#file-preview").empty();
    $("#message-input").val("");
  }

  function displayMessageOrFile(m) {
    m.fileInfo ? displayFileMessage(m) : displayMessage(m);
  }

  function displayMessage(m) {
    const own = m.username === username;
    $("#chat-messages").append(`
      <div class="message ${own ? "sent" : "received"}">
        <div class="message-content">${escapeHtml(m.message)}</div>
        <span class="message-time">
          ${new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
    `);
    scrollToBottom();
  }

  function displayFileMessage(m) {
    const f = m.fileInfo;
    if (!f) return;
    const path = f.path;
    const isImg = (f.mimetype || "").startsWith("image/");

    $("#chat-messages").append(`
      <div class="message ${m.username === username ? "sent" : "received"}">
        <div class="file-message">
          ${isImg ? `<img src="${path}" class="chat-img-thumb"/>` : `<a href="${path}" download>${escapeHtml(f.originalname)}</a>`}
          <div class="file-meta">${formatFileSize(f.size)}</div>
        </div>
      </div>
    `);

    scrollToBottom();
  }

  function displaySystemMessage(d) {
    $("#chat-messages").append(`
      <div class="message system">${escapeHtml(d.message)}</div>
    `);
    scrollToBottom();
  }

  function updateOnlineUsers(users) {
    $("#online-count").text(users.length);
    $("#online-users").html(
      [...new Set(users)]
        .map(u => `
        <div class="user-item">
          <div class="user-avatar" style="background:${avatarColor}">
            ${u[0].toUpperCase()}
          </div>${escapeHtml(u)}
        </div>`).join("")
    );
  }

  function showTypingIndicator(d) {
    d.isTyping && d.username !== username
      ? $("#typing-indicator").text(`${d.username} is typing...`).show()
      : $("#typing-indicator").hide();
  }

  function displayFilePreview() {
    $("#file-preview").html(
      selectedFiles
        .map((f, i) => `
        <div class="file-preview-item">
          ${f.type.startsWith("image/") ? `<img src="${URL.createObjectURL(f)}" class="file-preview-img"/>` : `<i class="fas fa-file"></i>`}
          <button class="remove-file" data-index="${i}">&times;</button>
        </div>`).join("")
    );
  }

  function removeFile(i) {
    selectedFiles.splice(i, 1);
    displayFilePreview();
  }

  function addToSharedFolder(file) {
    if (!file || !file.path || sharedFilesSet.has(file.path)) return;
    sharedFilesSet.add(file.path);
    $("#shared-files").prepend(`
      <div class="shared-file">
        <a href="${file.path}" target="_blank" download>
          <i class="fas fa-file"></i>
          ${escapeHtml(file.originalname)}
        </a>
      </div>
    `);
  }

  async function loadSharedFiles() {
    const res = await fetch(`/api/files/${groupName}`);
    const data = await res.json();
    if (!data.success) return;
    $("#shared-files").empty();
    sharedFilesSet.clear();
    data.files.forEach(addToSharedFolder);
  }

  function formatFileSize(b) {
    if (b === 0) return "0 B";
    const k = 1024;
    const i = Math.floor(Math.log(b) / Math.log(k));
    return (b / Math.pow(k, i)).toFixed(1) + ["B", "KB", "MB", "GB", "TB"][i];
  }

  function escapeHtml(t) {
    const d = document.createElement("div");
    d.textContent = t || "";
    return d.innerHTML.replace(/\n/g, "<br>");
  }

  function scrollToBottom() {
    const el = document.getElementById("chat-messages");
    setTimeout(() => el.scrollTop = el.scrollHeight, 50);
  }

  function showNotification(m, t = "info") {
    const n = $(`<div class="notification ${t}">${m}</div>`);
    $("body").append(n);
    setTimeout(() => n.fadeOut(() => n.remove()), 4000);
  }
});
