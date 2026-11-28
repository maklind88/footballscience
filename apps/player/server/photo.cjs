const { createProfileImageHandler } = require("../../../api/profile-image.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer, saveOwnAuthUser } = require("./player-access.cjs");

function createPhotoHandler({ config, bind = readBoundPlayer, createImageHandler = createProfileImageHandler } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    const auth = authorizationHeader(req);
    const { actor, demo, status } = await bind(auth);
    if (!actor || demo) return rejectPlayer(res, status);
    return createImageHandler({
      readActor: async () => actor,
      saveAuthUser: async (_id, { profileImageUrl }) => saveOwnAuthUser(target, auth, {
        data: { profileImageUrl, profile_image_url: profileImageUrl, avatarUrl: profileImageUrl, avatar_url: profileImageUrl },
      }),
    })(req, res);
  }, { config });
}

module.exports = createPhotoHandler();
module.exports.createPhotoHandler = createPhotoHandler;
