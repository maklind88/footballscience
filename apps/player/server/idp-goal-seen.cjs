const { createIdpPublicationSeenHandler } = require("./idp-publication-seen.cjs");

const createGoalSeenHandler = (options) => createIdpPublicationSeenHandler("goal", options);

module.exports = createGoalSeenHandler();
module.exports.createGoalSeenHandler = createGoalSeenHandler;
