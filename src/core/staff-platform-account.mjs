export function isStaffPlatformAccount(user) {
  return Boolean(user && user.playerOnly !== true && user.staffIdentityUnknown !== true);
}
