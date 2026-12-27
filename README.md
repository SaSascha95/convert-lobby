# Elo Brothers Convert Lobby – by Elobrother taiZen

Chrome extension (Manifest V3) for CS2 on faceit.com. One click turns your current party into a lobby in the club you choose and invites your teammates. It also adds useful details to the matchroom.

<img src="docs/page-menu.png" alt="Convert Lobby button with its settings menu" width="270">

## Features

### Convert your party into a club lobby

Click the logo button on faceit.com and the extension:

1. reads the players of your current party,
2. creates a new party in the chosen club with your settings (skill level, verification, voice, Party Finder),
3. invites the previous players,
4. optionally makes a chosen player party leader as soon as that player has joined.

Hover the button to choose your club and change the settings. The extension does not start until you have chosen a club. You can drag the button anywhere in the window. While the extension waits for the new party leader to join (up to 10 minutes), click the button to stop waiting and keep the current leader.

### Matchroom overlay

- **Average kills** and **average damage per round (ADR)** of the last 20 matches below each player name, coloured from red to green
- **Country flags** next to the player names
- **Player notes**: your own private notes on other players, shown again when you meet them in a later match
- **Coloured party lines**, so you can see who queued together

### Automation

Both options are off by default.

- **Auto-accept match**: accepts a found match after 5 seconds. Keep a FACEIT tab open.
- **Auto-copy server IP**: copies the connect command as soon as the match server is ready

### Map Positions

Write one text per map, for example the position you want to play. It is sent to your team chat once the map is decided. Leave a map empty to send nothing.

## Options

Click the extension icon in the Chrome toolbar. Changes are saved automatically.

<p>
  <img src="docs/menu-home.png" alt="Options menu" width="200">
  <img src="docs/menu-automation.png" alt="Automation options" width="200">
  <img src="docs/menu-overlay.png" alt="Overlay options" width="200">
  <img src="docs/menu-maps.png" alt="Map Positions options" width="200">
</p>

## Install

1. Download this repository (**Code > Download ZIP**) and unpack it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `faceit-big-lobby` folder.
4. Reload faceit.com.

**Update:** replace the files in the same folder, click the reload arrow of the extension on `chrome://extensions`, then reload faceit.com.

## Player notes and backup

Notes are stored only in your browser. They survive updates, but removing the extension or loading it from another folder means starting without them. Save a backup first: extension icon > **Overlay** > **Back up or restore**. The backup file opens in any browser and lists your notes player by player.

## Languages

The extension's own menus are in English. It is built to work with all 25 FACEIT page languages. English and German have been tested on the live site.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `storage` | Saves your options, map texts and notes in your browser |
| `debugger` | Performs real mouse clicks on faceit.com. Chrome shows a "debugging" bar while this runs. |
| `clipboardWrite` | Copies the server IP |

The extension runs only on `www.faceit.com` and talks only to FACEIT. See the [privacy policy](PRIVACY.md).

## Credits

Flag images: [country-flag-icons](https://gitlab.com/catamphetamine/country-flag-icons) (MIT, see `faceit-big-lobby/flags/LICENSE.txt`).

This is an unofficial project and is not affiliated with FACEIT.
