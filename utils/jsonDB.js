// db/JsonDB.js
const fs = require("fs-extra");
const path = require("path");

class JsonDB {
  constructor() {
    this.dataPath = path.join(__dirname, "../data");
    this.files = {
      users: "users.json",
      groups: "groups.json",
      messages: "messages.json",
      files: "files.json",
    };

    this.ensureDataDirectory();
    this.initFiles();
  }

  /* ===============================
     INIT
  ================================ */
  ensureDataDirectory() {
    fs.ensureDirSync(this.dataPath);
  }

  initFiles() {
    Object.values(this.files).forEach((file) => {
      const filePath = path.join(this.dataPath, file);
      if (!fs.existsSync(filePath)) {
        fs.writeJsonSync(filePath, [], { spaces: 2 });
      }
    });
  }

  /* ===============================
     CORE READ / WRITE
  ================================ */
  async readData(file) {
    const filePath = path.join(this.dataPath, file);
    try {
      const data = await fs.readJson(filePath);
      return Array.isArray(data) ? data : [];
    } catch (err) {
      await fs.writeJson(filePath, [], { spaces: 2 });
      return [];
    }
  }

  async writeData(file, data) {
    const filePath = path.join(this.dataPath, file);
    await fs.writeJson(filePath, data, { spaces: 2 });
    return true;
  }

  generateId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /* ===============================
     USERS
  ================================ */
  async addUser({ username, email = "" }) {
    const users = await this.readData(this.files.users);

    // prevent duplicate (case-insensitive)
    if (users.find((u) => u.username.toLowerCase() === username.toLowerCase())) {
      return null;
    }

    const user = {
      id: this.generateId(),
      username,
      email,
      joinedAt: new Date().toISOString(),
    };

    users.push(user);
    await this.writeData(this.files.users, users);
    return user;
  }

  async findUserByUsername(username) {
    const users = await this.readData(this.files.users);
    return users.find((u) => u.username.toLowerCase() === username.toLowerCase()) || null;
  }

  /* ===============================
     GROUPS
  ================================ */
  async createGroup({ name, creator }) {
    const groups = await this.readData(this.files.groups);

    // prevent duplicate group names (case-insensitive)
    if (groups.find((g) => g.name.toLowerCase() === name.toLowerCase())) {
      return null;
    }

    const group = {
      id: this.generateId(),
      name,
      creator,
      members: [creator],
      createdAt: new Date().toISOString(),
    };

    groups.push(group);
    await this.writeData(this.files.groups, groups);
    return group;
  }

  async findGroupByName(name) {
    const groups = await this.readData(this.files.groups);
    return groups.find((g) => g.name.toLowerCase() === name.toLowerCase()) || null;
  }

  async addUserToGroup(groupName, username) {
    const group = await this.findGroupByName(groupName);
    if (!group) return null;

    const userExists = await this.findUserByUsername(username);
    if (!userExists) return null;

    if (!group.members.includes(username)) {
      group.members.push(username);
      const groups = await this.readData(this.files.groups);
      const index = groups.findIndex((g) => g.id === group.id);
      groups[index] = group;
      await this.writeData(this.files.groups, groups);
    }

    return group;
  }

  /* ===============================
     MESSAGES
  ================================ */
  async saveMessage(data) {
    const messages = await this.readData(this.files.messages);

    const msg = {
      id: this.generateId(),
      ...data,
      timestamp: data.timestamp || new Date().toISOString(),
    };

    messages.push(msg);

    // keep last 1000 messages
    if (messages.length > 1000) {
      messages.splice(0, messages.length - 1000);
    }

    await this.writeData(this.files.messages, messages);
    return msg;
  }

  async getGroupMessages(groupName) {
    const messages = await this.readData(this.files.messages);
    return messages.filter((m) => m.groupName.toLowerCase() === groupName.toLowerCase());
  }

  async clearGroupMessages(groupName) {
    let messages = await this.readData(this.files.messages);
    messages = messages.filter((m) => m.groupName.toLowerCase() !== groupName.toLowerCase());
    await this.writeData(this.files.messages, messages);
    return true;
  }

  /* ===============================
     FILES
  ================================ */
  async saveFileInfo(data) {
    const files = await this.readData(this.files.files);

    const file = {
      id: this.generateId(),
      ...data,
      uploadedAt: new Date().toISOString(),
    };

    files.push(file);
    await this.writeData(this.files.files, files);
    return file;
  }

  async getGroupFiles(groupName) {
    const files = await this.readData(this.files.files);
    return files.filter((f) => f.groupName.toLowerCase() === groupName.toLowerCase());
  }
}

module.exports = new JsonDB();
