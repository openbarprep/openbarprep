/**
 * What `npm run deploy-guard` runs: the guard, always (`./deploy-guard.ts`).
 * A file of its own, so the guard never has to ask whether it is the file
 * being run. That question can be answered wrongly (a linked path, another
 * runner) and the answer "no" used to end the guard with success, letting
 * the deploy go on unchecked.
 */
import { main } from "./deploy-guard";

main();
