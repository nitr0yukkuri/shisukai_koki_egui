const { EventEmitter } = require("node:events");

const sessionBus = new EventEmitter();
sessionBus.setMaxListeners(32);

module.exports = { sessionBus };
