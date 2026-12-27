// Server only. Replace this body with your verified session lookup and a fresh
// membership check. Return null for signed out or { accessKey, tenantId: null }
// for a signed-in user without access. Never read a tenant from the request.
export async function identity(request) {
  void request;
  return null;
}
