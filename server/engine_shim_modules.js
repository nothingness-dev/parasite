const { parentPort } = require("worker_threads");

function post(msg) {
  if (parentPort) parentPort.postMessage(msg);
}

let currentServer = null;

class VirtualSocket {
  constructor(server, socketId) {
    this.server = server;
    this.id = socketId;
    this.data = {};
    this._handlers = new Map();
    server._virtualSockets.set(socketId, this);
  }

  on(event, cb) {
    const list = this._handlers.get(event) || [];
    list.push(cb);
    this._handlers.set(event, list);
  }

  emit(event, data) {
    post({ t: "emit", socketId: this.id, event, data });
  }

  join(roomId) {
    post({ t: "join", socketId: this.id, roomId });
  }

  leave(roomId) {
    post({ t: "leave", socketId: this.id, roomId });
  }

  to(roomId) {
    return {
      emit: (event, data) => post({ t: "broadcast", roomId, event, data }),
    };
  }

  _dispatch(event, data) {
    const list = this._handlers.get(event);
    if (!list) return;
    for (const cb of list) {
      try {
        cb(data);
      } catch (e) {
        console.error("[engine] handler error:", e);
      }
    }
  }
}

class VirtualServer {
  constructor(server, opts) {
    this._connHandler = null;
    this._virtualSockets = new Map();
    this.to = (roomId) => ({
      emit: (event, data) => post({ t: "broadcast", roomId, event, data }),
    });
    this.in = this.to;
    this.emit = (event, data) => post({ t: "broadcastAll", event, data });
    this.sockets = {
      sockets: {
        get: (id) => this._virtualSockets.get(id) || undefined,
      },
    };
    currentServer = this;
  }

  on(event, cb) {
    if (event === "connection") this._connHandler = cb;
  }

  handleConnect(socketId) {
    if (this._virtualSockets.has(socketId)) return;
    const vs = new VirtualSocket(this, socketId);
    if (!this._connHandler) return;
    try {
      this._connHandler(vs);
    } catch (e) {
      console.error("[engine] connection handler error:", e);
    }
  }

  handleDisconnect(socketId) {
    const vs = this._virtualSockets.get(socketId);
    if (!vs) return;
    vs._dispatch("disconnect", {});
    this._virtualSockets.delete(socketId);
  }

  handleEvent(socketId, event, data) {
    const vs = this._virtualSockets.get(socketId);
    if (!vs) return;
    vs._dispatch(event, data);
  }
}

const fakeServer = {
  listen(port, host, cb) {
    if (typeof host === "function") cb = host;
    if (typeof cb === "function") cb();
    post({ t: "ready" });
  },
};

const fakeApp = {
  use: () => fakeApp,
  get: () => fakeApp,
  post: () => fakeApp,
  set: () => fakeApp,
};

function express() {
  return fakeApp;
}
express.static = () => (req, res, next) => {
  if (next) next();
};

exports.post = post;
exports.express = express;
exports.fakeServer = fakeServer;
exports.VirtualServer = VirtualServer;
exports.VirtualSocket = VirtualSocket;
exports._getServer = () => currentServer;

if (parentPort) {
  parentPort.on("message", (msg) => {
    const io = currentServer;
    if (!io || !msg || !msg.t) return;
    if (msg.t === "connect") io.handleConnect(msg.socketId);
    else if (msg.t === "disconnect") io.handleDisconnect(msg.socketId);
    else if (msg.t === "event") {
      io.handleEvent(msg.socketId, msg.event, msg.payload);
      if (msg.membership) post({ t: "membership_finished", socketId: msg.socketId });
    }
  });
}
