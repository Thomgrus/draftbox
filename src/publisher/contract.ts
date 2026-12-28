// What the script that publishes a folder and whoever gives the command
// that runs it agree on.

// The variable of the environment that holds the ticket: other users of a
// machine read the arguments of a program, and not its environment.
export const TICKET_VARIABLE = "DRAFTBOX_TICKET";

// The oldest major version of Node that runs it: the oldest that Node still
// maintains. mise run test:oldest-node runs it with the first of them.
export const OLDEST_NODE = 22;
