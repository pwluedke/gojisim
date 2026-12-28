// Every rule in its own file (`src/rules/`, `defineRule`), which registers itself when it's
// imported. This file is only those imports, one line per rule, sorted by name, and nothing else:
// no list, no header line and no closing line, so a line-by-line merge (`merge=union` in
// `.gitattributes`) can only add whole lines, and a line that comes in twice does nothing. The run
// order comes from each rule's `order`, never from this file. Prettier leaves it alone
// (`.prettierignore`).
import "../rules/destroyRemovable";
import "../rules/discardKeepsCounter";
import "../rules/enablersFirst";
import "../rules/invadeDisrupts";
import "../rules/kg2026SearchCount";
import "../rules/noStackFresh";
import "../rules/removeMoveRemove";
import "../rules/takeAfterYes";
import "../rules/wranglerCounteredAnyway";
import "../rules/wranglerNoIdlePush";
import "../rules/wranglerCommitCounter";
import "../rules/wranglerNoZone7";
import "../rules/wranglerConserveRage";
import "../rules/wranglerOpeningDig";
import "../rules/wranglerPassThreat";
import "../rules/wranglerDigSpend";
import "../rules/wranglerNoPlanRage";
import "../rules/wranglerLastStand";
import "../rules/wranglerMirrorInvade";
import "../rules/wranglerGamLanding";
import "../rules/wranglerPushMonsterX";
import "../rules/wranglerKeepLanding";
import "../rules/wranglerResetDespair";
import "../rules/yahataMath";
