// An authorization server for the tests that no request to it concerns:
// it answers nothing, no request waits on it and it gave no token.
export const noAuthorizationServer = {
  answer: async () => {},
  pending: async () => undefined,
  given: async () => undefined,
};
