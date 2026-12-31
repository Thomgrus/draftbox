import { errors } from "oidc-provider";

// What a storage fails to use a code or a refresh token up with when another
// request did it first, having ended the grant: the server answers as it
// does to any grant that is over, and knows that two hold the same one.
export class UsedAgain extends errors.InvalidGrant {}
