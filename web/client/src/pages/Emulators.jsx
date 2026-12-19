import { Link, useParams } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import { detectPlatform } from '../format.js';

const DOLPHIN = 'https://dolphin-emu.org/download/';
const RETROARCH = 'https://www.retroarch.com/?page=platforms';

function Check() {
  return (
    <div className="panel">
      <h2>3. Check that RetroShelf sees them</h2>
      <ol className="steps">
        <li>Make sure RetroShelf is running on this computer (its window is open).</li>
        <li>Open <Link to="/devices">Devices</Link>. Within about 15 seconds this computer shows <span className="emu"><span className="has">Dolphin</span> <span className="has">RetroArch (mGBA, Mesen, Snes9x)</span></span> and lists the consoles it can play.</li>
        <li>Anything crossed out is still missing. Go back to that step. You don't need to restart RetroShelf.</li>
      </ol>
    </div>
  );
}

function Mac() {
  return (
    <>
      <div className="panel">
        <h2>1. Dolphin: Wii and GameCube</h2>
        <ol className="steps">
          <li>Open <a href={DOLPHIN} target="_blank" rel="noreferrer">Dolphin's download page</a> and click <b>macOS (ARM/Intel Universal)</b> under the newest release. You get a file ending in <code>.dmg</code>.</li>
          <li>Double-click the <code>.dmg</code>. In the window that opens, drag <b>Dolphin</b> onto the <b>Applications</b> folder.</li>
          <li>Open Dolphin once from Applications, then quit it. If macOS says it can't check it, use Open Anyway in System Settings, Privacy &amp; Security (same as RetroShelf).</li>
        </ol>
        <p className="found"><b>RetroShelf finds it at</b> <code>/Applications/Dolphin.app</code>. Nothing else to set up.</p>
      </div>
      <div className="panel">
        <h2>2. RetroArch: NES, SNES, Game Boy, Game Boy Color, Game Boy Advance</h2>
        <ol className="steps">
          <li>Open <a href={RETROARCH} target="_blank" rel="noreferrer">RetroArch's download page</a>, choose <b>macOS</b>, and download it. Open the <code>.dmg</code> and drag <b>RetroArch</b> onto <b>Applications</b>.</li>
          <li>Open RetroArch. RetroArch doesn't play anything on its own: it needs a small add-on per console, called a core.</li>
          <li>In RetroArch's menu go to <b>Main Menu</b>, <b>Online Updater</b>, <b>Core Downloader</b>, and download these three, one at a time:
            <ul>
              <li><b>Nintendo - NES / Famicom (Mesen)</b>, for NES</li>
              <li><b>Nintendo - SNES / SFC (Snes9x - Current)</b>, for SNES. Pick the one called just Snes9x or Snes9x - Current, not 2002, 2005 or 2010.</li>
              <li><b>Nintendo - Game Boy Advance (mGBA)</b>, for Game Boy, Game Boy Color and Game Boy Advance</li>
            </ul>
          </li>
          <li>Quit RetroArch.</li>
        </ol>
        <p className="found"><b>RetroShelf finds it at</b> <code>/Applications/RetroArch.app</code>, and the cores in <code>~/Library/Application Support/RetroArch/cores</code>, which is where the Core Downloader puts them.</p>
      </div>
      <Check />
      <div className="panel">
        <h2>Still crossed out?</h2>
        <ul className="steps">
          <li><b>Dolphin or RetroArch:</b> it has to be in the main <b>Applications</b> folder, not left inside the <code>.dmg</code> window or in Downloads. Or drag it into the <b>Emulators</b> folder inside RetroShelf, which works too.</li>
          <li><b>RetroArch from Steam or the App Store:</b> those keep cores somewhere else. Use the download from RetroArch's site instead.</li>
          <li><b>A core:</b> open the Core Downloader again and check its name has a check mark. Snes9x 2002, 2005 and 2010 don't count.</li>
        </ul>
      </div>
    </>
  );
}

function Windows() {
  return (
    <>
      <div className="panel">
        <h2>1. Dolphin: Wii and GameCube</h2>
        <ol className="steps">
          <li>Open <a href={DOLPHIN} target="_blank" rel="noreferrer">Dolphin's download page</a> and click <b>Windows x64</b> under the newest release (<b>Windows arm64</b> only if your PC has an ARM processor). You get a file ending in <code>.7z</code>. Dolphin has no installer.</li>
          <li>Right-click the <code>.7z</code> file and choose <b>Extract All</b>. On Windows 10, if there's no Extract All for it, install <a href="https://www.7-zip.org/" target="_blank" rel="noreferrer">7-Zip</a> first, then right-click, 7-Zip, Extract Here.</li>
          <li>You get a folder called <b>Dolphin-x64</b>. Move that whole folder into the <b>Emulators</b> folder inside your RetroShelf folder, so you end up with <code>RetroShelf\Emulators\Dolphin-x64\Dolphin.exe</code>.</li>
        </ol>
        <p className="found"><b>RetroShelf finds it</b> anywhere inside <code>RetroShelf\Emulators</code>, or at <code>C:\Program Files\Dolphin-x64</code>.</p>
      </div>
      <div className="panel">
        <h2>2. RetroArch: NES, SNES, Game Boy, Game Boy Color, Game Boy Advance</h2>
        <ol className="steps">
          <li>Open <a href={RETROARCH} target="_blank" rel="noreferrer">RetroArch's download page</a>, choose <b>Windows</b>, and download the <b>Installer</b> (64-bit). Run it and keep the folder it suggests, <code>C:\RetroArch-Win64</code>.</li>
          <li>Open RetroArch. RetroArch doesn't play anything on its own: it needs a small add-on per console, called a core.</li>
          <li>In RetroArch's menu go to <b>Main Menu</b>, <b>Online Updater</b>, <b>Core Downloader</b>, and download these three, one at a time:
            <ul>
              <li><b>Nintendo - NES / Famicom (Mesen)</b>, for NES</li>
              <li><b>Nintendo - SNES / SFC (Snes9x - Current)</b>, for SNES. Pick the one called just Snes9x or Snes9x - Current, not 2002, 2005 or 2010.</li>
              <li><b>Nintendo - Game Boy Advance (mGBA)</b>, for Game Boy, Game Boy Color and Game Boy Advance</li>
            </ul>
          </li>
          <li>Close RetroArch.</li>
        </ol>
        <p className="found"><b>RetroShelf finds it at</b> <code>C:\RetroArch-Win64\retroarch.exe</code> (or Program Files, Steam, or inside <code>RetroShelf\Emulators</code>), and the cores in the <code>cores</code> folder next to it.</p>
      </div>
      <Check />
      <div className="panel">
        <h2>Still crossed out?</h2>
        <ul className="steps">
          <li><b>Dolphin:</b> check that <code>Dolphin.exe</code> is inside the <b>Emulators</b> folder of the same RetroShelf folder you start RetroShelf from, not still in Downloads.</li>
          <li><b>RetroArch:</b> if you installed it somewhere else, move its whole folder into <code>RetroShelf\Emulators</code>.</li>
          <li><b>A core:</b> open the Core Downloader again and check its name has a check mark. Snes9x 2002, 2005 and 2010 don't count.</li>
        </ul>
      </div>
    </>
  );
}

export default function Emulators() {
  const { os: osParam } = useParams();
  const os = osParam === 'windows' || osParam === 'mac' ? osParam : (detectPlatform() === 'windows' ? 'windows' : 'mac');
  return (
    <Page title="Get the emulators" sub="RetroShelf opens games in two free emulators. Install them on each computer you play on, and RetroShelf finds them by itself.">
      <div className="tabs" role="tablist" style={{ maxWidth: 360 }}>
        <Link role="tab" aria-selected={os === 'mac'} to="/emulators/mac">Mac</Link>
        <Link role="tab" aria-selected={os === 'windows'} to="/emulators/windows">Windows</Link>
      </div>
      <div className="note"><b>Which do I need?</b> Dolphin for Wii and GameCube games. RetroArch for NES, SNES and Game Boy games. Most people want both. Neither needs BIOS files for these consoles.</div>
      {os === 'mac' ? <Mac /> : <Windows />}
    </Page>
  );
}
