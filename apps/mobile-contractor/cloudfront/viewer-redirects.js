function rewrite(request) {
  var uri = request.uri || '/';
  if (uri.length > 1 && uri.charAt(uri.length - 1) === '/') uri = uri.slice(0, -1);
  var rules = [
    ['/j/', '[token].html'],
    ['/s/', '[token].html'],
    ['/p/', '[token].html'],
    ['/r/', '[token].html'],
    ['/job-chats/', '[id].html'],
    ['/access/', '[token].html'],
    ['/claim-listing/', '[token].html'],
    ['/contractor/listings/', '[id].html'],
    ['/articles/', '[slug].html'],
  ];
  for (var i = 0; i < rules.length; i++) {
    var prefix = rules[i][0];
    var shell = rules[i][1];
    if (uri.indexOf(prefix) !== 0) continue;
    var token = uri.slice(prefix.length);
    if (token && token.indexOf('/') === -1 && token !== shell.replace('.html', '')) {
      request.uri = prefix + shell;
      return request;
    }
  }
  if (uri !== '/' && uri.indexOf('.') === -1) {
    request.uri = uri + '.html';
  }
  return request;
}

function handler(event) {
  return rewrite(event.request);
}
