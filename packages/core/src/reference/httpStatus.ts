export type HttpStatusCategory = 'informational' | 'success' | 'redirection' | 'client-error' | 'server-error';

export interface HttpStatus {
  code: number;
  /** The reason phrase of the IANA registry; English in every language. */
  name: string;
  category: HttpStatusCategory;
  /** English fallback of the translated description; one sentence of at most 160 characters. */
  description: string;
}

const CATEGORIES: readonly HttpStatusCategory[] = [
  'informational',
  'success',
  'redirection',
  'client-error',
  'server-error',
];

const status = (code: number, name: string, description: string): HttpStatus => ({
  code,
  name,
  category: CATEGORIES[Math.floor(code / 100) - 1] as HttpStatusCategory,
  description,
});

// Written from RFC 9110 and the RFCs the IANA HTTP status code registry cites for the other codes. A description
// holds no brace, which a message would read as a placeholder (a test checks it).
const HTTP_STATUS: readonly HttpStatus[] = [
  status(100, 'Continue', 'The request head was accepted, so the client may go on and send the body.'),
  status(
    101,
    'Switching Protocols',
    'The server agrees to change to the protocol the client asked for, such as WebSocket.',
  ),
  status(
    102,
    'Processing',
    'The server has the request and is still working on it, so the client should keep waiting.',
  ),
  status(
    103,
    'Early Hints',
    'Headers sent ahead of the final answer, so the client can start loading resources sooner.',
  ),

  status(200, 'OK', 'The request succeeded, and the response carries the result.'),
  status(201, 'Created', 'The request succeeded and made a new resource, usually named in the Location header.'),
  status(202, 'Accepted', 'The request was taken on, but its processing is not finished and may still fail.'),
  status(
    203,
    'Non-Authoritative Information',
    'The request succeeded, but a proxy changed the content the origin server sent.',
  ),
  status(204, 'No Content', 'The request succeeded and there is nothing to send back in the body.'),
  status(205, 'Reset Content', 'The request succeeded, and the client should clear the form or view that sent it.'),
  status(206, 'Partial Content', 'The server sends only the byte range the client asked for with a Range header.'),
  status(207, 'Multi-Status', 'One response reports separate outcomes for several resources, as WebDAV does.'),
  status(
    208,
    'Already Reported',
    'The members of this WebDAV binding were already listed earlier in the same response.',
  ),
  status(
    226,
    'IM Used',
    'The response is the result of applying instance manipulations, such as a delta, to the resource.',
  ),

  status(300, 'Multiple Choices', 'The resource has several representations, and the client has to pick one.'),
  status(301, 'Moved Permanently', 'The resource has a new permanent address, and clients should use it from now on.'),
  status(
    302,
    'Found',
    'The resource is temporarily at another address, and the client should keep using the original one.',
  ),
  status(303, 'See Other', 'The result is at another address, which the client should fetch with a GET request.'),
  status(304, 'Not Modified', 'The cached copy is still current, so the server sends no body.'),
  status(305, 'Use Proxy', 'Defined long ago to point to a proxy; it is deprecated, and clients must not rely on it.'),
  status(
    307,
    'Temporary Redirect',
    'The resource is temporarily elsewhere, and the client must repeat the request with the same method.',
  ),
  status(
    308,
    'Permanent Redirect',
    'The resource has moved for good, and the client must repeat the request with the same method.',
  ),

  status(400, 'Bad Request', 'The server cannot process the request because it is malformed or otherwise invalid.'),
  status(401, 'Unauthorized', 'The request lacks valid authentication, and the response says how to authenticate.'),
  status(402, 'Payment Required', 'Reserved for future use; some services answer with it when a payment is due.'),
  status(403, 'Forbidden', 'The server understood the request but refuses to act on it, even with authentication.'),
  status(404, 'Not Found', 'The server has nothing at this address, or does not want to say that it does.'),
  status(
    405,
    'Method Not Allowed',
    'The resource does not support this method, and the Allow header lists those it does.',
  ),
  status(
    406,
    'Not Acceptable',
    'The server cannot produce a representation that matches the Accept headers of the request.',
  ),
  status(407, 'Proxy Authentication Required', 'Like 401, but the client has to authenticate with the proxy first.'),
  status(408, 'Request Timeout', 'The server gave up waiting for the client to finish sending the request.'),
  status(409, 'Conflict', 'The request clashes with the current state of the resource, for example an edit conflict.'),
  status(410, 'Gone', 'The resource used to exist here and has been removed on purpose, with no new address.'),
  status(411, 'Length Required', 'The server insists on a Content-Length header, which the request did not have.'),
  status(412, 'Precondition Failed', 'A condition in the request headers, such as If-Match, was false on the server.'),
  status(413, 'Content Too Large', 'The body of the request is larger than the server is willing or able to process.'),
  status(414, 'URI Too Long', 'The address in the request is longer than the server is willing to interpret.'),
  status(415, 'Unsupported Media Type', 'The server does not accept the format of the request body.'),
  status(416, 'Range Not Satisfiable', 'None of the byte ranges the client asked for fits inside the resource.'),
  status(417, 'Expectation Failed', 'The server cannot meet the requirement given in the Expect header.'),
  status(
    418,
    "I'm a teapot",
    'A joke from RFC 2324: a teapot refuses to brew coffee. Some services use it to turn away bots.',
  ),
  status(
    421,
    'Misdirected Request',
    'The request went to a server that cannot give an answer for this combination of scheme and host.',
  ),
  status(
    422,
    'Unprocessable Content',
    'The request is well formed and of a supported type, but its content breaks the rules of the API.',
  ),
  status(423, 'Locked', 'The resource is locked, as in WebDAV, so the request cannot change it.'),
  status(424, 'Failed Dependency', 'The request depended on another action that failed, so it was not carried out.'),
  status(425, 'Too Early', 'The server will not risk handling a request that could be replayed, as in TLS early data.'),
  status(
    426,
    'Upgrade Required',
    'The client has to switch to another protocol, named in the Upgrade header, to continue.',
  ),
  status(428, 'Precondition Required', 'The server requires the request to be conditional, to stop lost updates.'),
  status(
    429,
    'Too Many Requests',
    'The client sent too many requests in a given time; a Retry-After header may say when to return.',
  ),
  status(
    431,
    'Request Header Fields Too Large',
    'A single header, or all of them together, is too large for the server to accept.',
  ),
  status(
    451,
    'Unavailable For Legal Reasons',
    'The server cannot show this resource because of a legal demand, such as a court order.',
  ),

  status(
    500,
    'Internal Server Error',
    'The server hit an unexpected condition that kept it from answering the request.',
  ),
  status(501, 'Not Implemented', 'The server does not support what the request needs, for instance an unknown method.'),
  status(502, 'Bad Gateway', 'A gateway or proxy got an invalid response from the server behind it.'),
  status(
    503,
    'Service Unavailable',
    'The server cannot answer right now, because it is overloaded or down for maintenance.',
  ),
  status(504, 'Gateway Timeout', 'A gateway or proxy did not get an answer from the server behind it in time.'),
  status(505, 'HTTP Version Not Supported', 'The server does not support the HTTP version used in the request.'),
  status(
    506,
    'Variant Also Negotiates',
    'A configuration error: the chosen variant is itself set up to negotiate content.',
  ),
  status(507, 'Insufficient Storage', 'The server has no room left to store what the request needs, as in WebDAV.'),
  status(508, 'Loop Detected', 'The server stopped because it found an endless loop while processing the request.'),
  status(510, 'Not Extended', 'The request lacks an extension the server requires; the code is obsolete.'),
  status(
    511,
    'Network Authentication Required',
    'The client must log in to the network, as at a captive portal, before it gets access.',
  ),
];

/** An empty query lists everything; else a code, a name or a description that contains the query, ignoring case. */
export function listHttpStatus(query: string): HttpStatus[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return [...HTTP_STATUS];
  return HTTP_STATUS.filter(
    (entry) =>
      String(entry.code).includes(wanted) ||
      entry.name.toLowerCase().includes(wanted) ||
      entry.description.toLowerCase().includes(wanted),
  );
}
