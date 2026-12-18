import { setLeakCheck } from "../src/choices";

// Dec 18: a public choice offering hidden cards throws in these tests (the view-leak check).
setLeakCheck(true);
