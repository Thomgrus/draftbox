// An authorization server for the tests that no request to it concerns:
// it answers nothing and no request waits on it.
export const noAuthorizationServer = {
  answer: async () => {},
  pending: async () => undefined,
};
