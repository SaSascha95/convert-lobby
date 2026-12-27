# Convert Lobby – by EloBrothers

Chrome extension (Manifest V3) for faceit.com (CS2). Adds a floating **CONVERT LOBBY** button that:

1. reads the players of your current party,
2. opens the chosen club's Parties page and creates a new party (skill level, verification, voice, party finder),
3. invites the previous players and, once all of them have joined, optionally makes a chosen player party leader.

## Screenshot

<img src="docs/screenshot.png" alt="Convert Lobby settings menu" width="270">

## Install

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `faceit-big-lobby` folder.
3. Reload faceit.com.

Hover the button to change settings (level from/to, toggles, club, party leader). While waiting for players (up to 10 minutes) the button shows how many have joined; click it to stop waiting and keep the current leader.

Note: the extension uses the Chrome debugger permission for real mouse clicks, so Chrome briefly shows a "debugging" bar while it runs.
