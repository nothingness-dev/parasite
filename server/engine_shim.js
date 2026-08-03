const path = require("path");
const Module = require("module");

const SHIM_EXPRESS = path.join(__dirname, "shim_express.js");
const SHIM_HTTP = path.join(__dirname, "shim_http.js");
const SHIM_SOCKET_IO = path.join(__dirname, "shim_socket_io.js");

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === "express") return SHIM_EXPRESS;
  if (request === "http") return SHIM_HTTP;
  if (request === "socket.io") return SHIM_SOCKET_IO;
  return origResolve.call(this, request, parent, isMain, options);
};

require(path.join(__dirname, "engine_shim_modules.js"));
require(path.join(__dirname, "engine.js"));
