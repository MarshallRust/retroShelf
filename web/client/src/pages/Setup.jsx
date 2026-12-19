import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import { detectPlatform } from '../format.js';
import GetApp from '../components/GetApp.jsx';

const START = 'Start RetroShelf';

function Mac() {
  return (
    <>
      <div className="note note-fun">
        <b>I promise this isn't malware.</b> It's a college student's side project, and Apple charges $99 a year to vouch
        for people like me. So the first time you open it, your Mac is going to be suspicious. That's fair. Here's how to
        tell it you're okay with it. You only do this once.
      </div>

      <div className="panel">
        <h2>1. Unzip it</h2>
        <ol className="steps">
          <li>Open your <b>Downloads</b> folder and double-click <b>RetroShelf (Mac).zip</b>. You get a folder called <b>RetroShelf</b>. (Safari sometimes unzips it for you, so the folder may already be there.)</li>
          <li>Drag that folder into your home folder (in Finder: <b>Go</b>, then <b>Home</b>). It works in Downloads too, but macOS asks an extra question there.</li>
        </ol>
      </div>

      <div className="panel">
        <h2>2. Open it the first time</h2>
        <ol className="steps">
          <li>Double-click <b>{START}</b> in the RetroShelf folder.</li>
          <li>
            macOS says something like <q>“{START}.command” Not Opened. Apple could not verify it is free of malware.</q>{' '}
            Click <b>Done</b>. Not Move to Trash.
          </li>
          <li>Open the Apple menu, then <b>System Settings</b>, then <b>Privacy &amp; Security</b>.</li>
          <li>Scroll down to the <b>Security</b> section. You'll see <q>“{START}.command” was blocked to protect your Mac.</q> Click <b>Open Anyway</b> and enter your Mac password.</li>
          <li>Double-click <b>{START}</b> again. When macOS asks one last time, click <b>Open Anyway</b>.</li>
        </ol>
        <p className="muted">On macOS Sonoma (14) or older it's quicker: Control-click the file, choose <b>Open</b>, then click <b>Open</b> again.</p>
      </div>

      <div className="panel">
        <h2>3. Leave the window open</h2>
        <ol className="steps">
          <li>A Terminal window opens. You don't type anything in it.</li>
          <li>The first time, it downloads Node from nodejs.org (about 45 MB). RetroShelf runs on Node. This happens once.</li>
          <li>If macOS asks whether <b>Terminal</b> may access files in a folder, click <b>Allow</b>. That's RetroShelf using its own folder.</li>
          <li>You should see <q>Connected</q>, and a line saying which emulators it found. The Devices page now shows this computer as <b>Connected</b>.</li>
          <li>Leave the window open while you play or host. Close it, or press Control-C in it, to disconnect.</li>
        </ol>
        <p className="muted">From now on, just double-click {START}. No more warnings.</p>
      </div>

      <div className="panel">
        <h2>4. Get the emulators</h2>
        <p>RetroShelf opens games in Dolphin (Wii and GameCube) and RetroArch (NES, SNES and Game Boy). Follow <Link to="/emulators/mac">Get the emulators</Link>: it shows where to download each one, where to put it so RetroShelf finds it, and how to check.</p>
      </div>

      <div className="panel">
        <h2>If something goes wrong</h2>
        <ul className="steps">
          <li><b>“You do not have appropriate access privileges”</b>: the zip was unzipped by another app, which dropped the setting that lets the file run. Delete the folder and unzip again by double-clicking the zip in Finder.</li>
          <li><b>“This computer's key was refused”</b>: you clicked Download again for this computer, which switched this copy off on purpose. Use the newest one.</li>
          <li><b>“Cannot reach the website”</b>: check your internet. It keeps retrying by itself.</li>
        </ul>
      </div>
    </>
  );
}

function Windows() {
  return (
    <>
      <div className="note note-fun">
        <b>Windows is going to act like I'm trying to hack you. I'm not.</b> Microsoft just doesn't know who I am, and
        getting introduced costs money I'm currently spending on ramen. Here's how to get past the warning. You only do
        this once.
      </div>

      <div className="panel">
        <h2>1. Unzip it</h2>
        <ol className="steps">
          <li>Open your <b>Downloads</b> folder, right-click <b>RetroShelf (Windows).zip</b>, choose <b>Extract All</b>, then <b>Extract</b>. Don't run anything from inside the zip. It won't work from there.</li>
          <li>Move the new <b>RetroShelf</b> folder to your user folder, for example <code>C:\Users\you\RetroShelf</code>. Not Program Files, because only administrators can change files there.</li>
        </ol>
      </div>

      <div className="panel">
        <h2>2. Open it the first time</h2>
        <ol className="steps">
          <li>Double-click <b>{START}</b>. It may show as <b>{START}.bat</b>.</li>
          <li>If a blue box says <q>Windows protected your PC</q>, click <b>More info</b>, then <b>Run anyway</b>.</li>
          <li>If a box says <q>The publisher could not be verified. Are you sure you want to run this software?</q>, click <b>Run</b>.</li>
        </ol>
      </div>

      <div className="panel">
        <h2>3. Leave the window open</h2>
        <ol className="steps">
          <li>A black Command Prompt window opens. You don't type anything in it.</li>
          <li>The first time, it downloads Node from nodejs.org (about 30 MB). RetroShelf runs on Node. This happens once.</li>
          <li>You should see <q>Connected</q>, and a line saying which emulators it found. The Devices page now shows this computer as <b>Connected</b>.</li>
          <li>Leave the window open while you play or host. Close it, or press Ctrl+C in it, to disconnect.</li>
        </ol>
        <p className="muted">From now on, just double-click {START}. No more warnings.</p>
      </div>

      <div className="panel">
        <h2>4. Get the emulators</h2>
        <p>RetroShelf opens games in Dolphin (Wii and GameCube) and RetroArch (NES, SNES and Game Boy). Follow <Link to="/emulators/windows">Get the emulators</Link>: it shows where to download each one, where to put it so RetroShelf finds it, and how to check.</p>
      </div>

      <div className="panel">
        <h2>If something goes wrong</h2>
        <ul className="steps">
          <li><b>“Some of the RetroShelf files are missing”</b>: it ran from inside the zip. Extract All first, then run it from the new folder.</li>
          <li><b>“Could not get Node”</b>: check your internet, then double-click Start again.</li>
          <li><b>“This computer's key was refused”</b>: you clicked Download again for this computer, which switched this copy off on purpose. Use the newest one.</li>
        </ul>
      </div>
    </>
  );
}

export default function Setup() {
  const { os: osParam } = useParams();
  const [params] = useSearchParams();
  const os = osParam === 'windows' || osParam === 'mac' ? osParam : (detectPlatform() === 'windows' ? 'windows' : 'mac');
  const keep = [params.get('downloaded') && 'downloaded=1', params.get('hosting') && 'hosting=1'].filter(Boolean).join('&');
  return (
    <Page
      title={os === 'mac' ? 'Set up RetroShelf on a Mac' : 'Set up RetroShelf on Windows'}
      sub={params.get('downloaded') ? 'RetroShelf is downloading. Here is what to do with it.' : 'How to unzip RetroShelf, get past the first-run warning, and get the emulators.'}
      back={{ to: '/devices', label: 'Devices' }}
    >
      <div className="tabs" role="tablist" style={{ maxWidth: 360 }}>
        <Link role="tab" aria-selected={os === 'mac'} to={`/setup/mac${keep ? `?${keep}` : ''}`}>Mac</Link>
        <Link role="tab" aria-selected={os === 'windows'} to={`/setup/windows${keep ? `?${keep}` : ''}`}>Windows</Link>
      </div>
      {!params.get('downloaded') && (
        <div className="panel">
          <h2>Download it</h2>
          <GetApp only={os} />
        </div>
      )}
      {params.get('hosting') && (
        <div className="note note-ok">
          <b>This copy is set to host your shelf.</b> Once it's running, it opens its <b>My shelf</b> folder. Put your games in
          the folder for each console (<code>wii</code>, <code>gba</code> and so on), and they show up on your shelf a few seconds after
          they finish copying. Leave the RetroShelf window open while people use your shelf.
        </div>
      )}
      {os === 'mac' ? <Mac /> : <Windows />}
      <section className="block">
        <h2>What it does, and doesn't</h2>
        <p className="muted">
          RetroShelf only uses its own folder: it saves games you play into <b>Downloaded</b>, and if this computer
          hosts a shelf, it shares the games in <b>My shelf</b>. It only talks to this website, opens Dolphin or
          RetroArch when you press Play, doesn't install anything, never asks for your RetroShelf password, and stops the
          moment you close its window. The file retroshelf.json holds a key for this computer, so keep the folder to
          yourself.
        </p>
      </section>
    </Page>
  );
}

/** Old links (/host-kit/mac) go to the new page. */
export function OldSetupLink() {
  const { os } = useParams();
  return <Navigate to={`/setup/${os === 'windows' ? 'windows' : 'mac'}`} replace />;
}
