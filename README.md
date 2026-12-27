<p align="center">
  <img src="docs/banner.png" alt="Elo Brothers Convert Lobby: turn your CS2 party into a lobby in your club" width="100%">
</p>

<p align="center">
  <b>Chrome extension for CS2 on faceit.com.</b><br>
  One click turns your party into a lobby in your club and invites your teammates.
</p>

<p align="center">
  <a href="https://github.com/SaschaBorowski/convert-lobby/raw/main/download/elobrothers-convert-lobby.zip"><img src="docs/download.svg" alt="Download ZIP" width="240"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#update">Update</a> ·
  <a href="#player-notes-and-backup">Notes backup</a> ·
  <a href="PRIVACY.md">Privacy</a>
</p>

## Features

### Your party. Your club. One click.

<img src="docs/club-lobby.png" alt="Convert Lobby button with its settings menu" width="100%">

Click the logo button on faceit.com and the extension:

1. reads the players of your current party,
2. creates a new party in your club with your settings (skill level, verification, voice, Party Finder),
3. invites your teammates,
4. makes a player of your choice party leader as soon as they have joined, if you want that.

Hover the button to choose your club and change the settings. You can drag the button anywhere in the window. While it waits for the new party leader (up to 10 minutes), click it to stop waiting and keep the current leader.

### Know who you play with

<img src="docs/matchroom.png" alt="Matchroom with average kills, ADR, country flags and coloured party lines" width="100%">

- **Average kills** and **damage per round (ADR)** of the last 20 matches, coloured from red to green
- **Country flags** next to the player names
- **Coloured party lines** that show who queued together

### Remember every player

<img src="docs/player-notes.png" alt="Private note on a player in the matchroom" width="100%">

Write a private note on any other player. It shows up again when you meet them in a later match. Only you can see it.

### More options

Click the extension icon in the Chrome toolbar. Changes are saved automatically.

<table>
  <tr>
    <td width="50%"><img src="docs/map-positions.png" alt="Map Positions options"></td>
    <td width="50%"><img src="docs/automation.png" alt="Automation options"></td>
  </tr>
  <tr>
    <td valign="top"><b>Map Positions</b><br>Write one text per map. It goes to your team chat once the map is decided. Leave a map empty to send nothing.</td>
    <td valign="top"><b>Automation</b><br>Accept found matches after 5 seconds and copy the server IP when the server is ready. Both are off until you switch them on. Keep a FACEIT tab open.</td>
  </tr>
</table>

## Install

1. **[Download the ZIP](https://github.com/SaschaBorowski/convert-lobby/raw/main/download/elobrothers-convert-lobby.zip)** and unpack it into its own folder. Keep that folder, Chrome loads the extension from it.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and select the folder.
4. Reload faceit.com, hover the logo button and choose your club.

## Update

1. Download the new ZIP and replace the files in **the same folder**.
2. Click the reload arrow of the extension on `chrome://extensions`.
3. Reload faceit.com.

> [!IMPORTANT]
> Do not remove the extension and do not load it from another folder. Your player notes would be missing.

## Player notes and backup

Notes are stored only in your browser. To save them as a file, click the extension icon, then **Overlay** > **Back up or restore**. The file opens in any browser and lists your notes player by player.

<details>
<summary><b>Languages</b></summary>

The extension's own menus are in English. It is built to work with all 25 FACEIT page languages. English and German have been tested on the live site.

</details>

<details>
<summary><b>Permissions</b></summary>

| Permission | Why it is needed |
| --- | --- |
| `storage` | Saves your options, map texts and notes in your browser |
| `debugger` | Performs real mouse clicks on faceit.com. Chrome shows a "debugging" bar while this runs. |
| `clipboardWrite` | Copies the server IP |

The extension runs only on `www.faceit.com` and talks only to FACEIT. See the [privacy policy](PRIVACY.md).

</details>

## Credits

Made by Elobrother taiZen. If you like it, you can [buy me a coffee](https://buymeacoffee.com/taizenn).

Flag images: [country-flag-icons](https://gitlab.com/catamphetamine/country-flag-icons) (MIT, see [license](faceit-big-lobby/flags/LICENSE.txt)). This is an unofficial project and is not affiliated with FACEIT.
