import type { Tool } from "../registry.js";
import * as accounts from "./accounts.js";
import * as frontDesk from "./front_desk.js";
import * as purchase from "./purchase.js";
import * as reports from "./reports.js";
import * as sales from "./sales.js";
import * as everything from "./everything.js";
import * as office from "./office.js";
import { findPerson, findProduct, listEveryPart } from "./shared.js";
import * as stock from "./stock.js";

/** Every tool of dYna Business. A tool that is not in this list does not exist. */
export const TOOLS: readonly Tool[] = [
  findProduct, findPerson, listEveryPart,
  ...[frontDesk, stock, sales, purchase, accounts, reports, office, everything].flatMap((file) => Object.values(file) as Tool[]),
];
