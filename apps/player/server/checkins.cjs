const { createRpeResponseHandler } = require("../../../api/performance-rpe.js");
const { playerRoute } = require("./player-access.cjs");

module.exports = playerRoute(["GET", "POST"], createRpeResponseHandler({ standalone: true }));
