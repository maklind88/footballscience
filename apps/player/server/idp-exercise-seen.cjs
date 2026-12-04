const { createIdpPublicationSeenHandler } = require("./idp-publication-seen.cjs");

const createExerciseSeenHandler = (options) => createIdpPublicationSeenHandler("exercise", options);

module.exports = createExerciseSeenHandler();
module.exports.createExerciseSeenHandler = createExerciseSeenHandler;
