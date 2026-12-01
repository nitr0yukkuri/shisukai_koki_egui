function isAllowedMediaDocument(expectedUrl, requestingUrl) {
  if (!expectedUrl || !requestingUrl) return false;
  try {
    const expected = new URL(expectedUrl);
    const requested = new URL(requestingUrl);
    expected.search = "";
    expected.hash = "";
    requested.search = "";
    requested.hash = "";

    if (expected.protocol === "file:") {
      return requested.protocol === "file:" && requested.href === expected.href;
    }
    return requested.protocol === expected.protocol
      && requested.origin === expected.origin
      && requested.pathname === expected.pathname
      && !requested.username
      && !requested.password;
  } catch {
    return false;
  }
}

function isAllowedMediaOrigin(expectedUrl, requestingOrigin, requestingUrl) {
  if (!expectedUrl || !requestingOrigin) return false;
  try {
    const expected = new URL(expectedUrl);
    if (requestingOrigin === "null") {
      return expected.protocol === "file:"
        && isAllowedMediaDocument(expected.href, requestingUrl);
    }
    const requesting = new URL(requestingOrigin);
    return requesting.protocol === expected.protocol && requesting.origin === expected.origin;
  } catch {
    return false;
  }
}

module.exports = { isAllowedMediaDocument, isAllowedMediaOrigin };
