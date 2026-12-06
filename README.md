# RDM Tool

An Electron desktop prototype for Art-Net RDM discovery and fixture patching. On first launch it starts in simulator mode with eight fixtures and two simulated nodes; these are illustrative, not emulations of specific vendor firmware.

## Run

Requires Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Select an IPv4 adapter in the toolbar to bind UDP port 6454 and use a real network. The last selected adapter or simulator mode is restored on startup. If an adapter is unavailable, an error is shown instead of connecting to a different network. The application sends ArtPoll to the adapter's subnet broadcast and the standard Art-Net broadcasts, and uses unicast for TOD and RDM requests. Make sure the firewall permits UDP 6454 and no other application owns the selected port.

If the selected adapter disappears or the Art-Net socket fails, the connection is stopped and retained nodes and fixtures are no longer shown as online; their actual status cannot be verified until reconnection. The adapter list refreshes every three seconds, and the app automatically retries the selected adapter when it is available. You can also use **Reconnect** or select another adapter. Reconnection rebuilds the discovered list.

**Network Nodes**, available from the toolbar or the **Window** menu, groups ArtPollReply bindings by physical node and shows names, IP, MAC (when supplied), ports, protocols, universes, cached RDM device count and last-seen status. Click the name or IP column header to sort; click a node name to filter fixtures, or its IP address to open its web interface in the default browser. Click outside the window or press Escape to close it. Clear the node filter above the fixture table. Device counts include retained offline fixtures. The fixture table's universe filter accepts a protocol or universe value; sACN ports without a known universe show **Unknown** rather than an invented address.

**Art-Net Devices**, also available from the toolbar and **Window** menu, lists ArtPoll responders on the selected network interface even when they have no RDM fixtures. Bindings are grouped by physical device; last-seen and online status update as replies arrive or time out. **Poll devices now** sends an ArtPoll without waiting for the background cycle. Discovery depends on devices answering ArtPoll; it cannot find devices that do not respond or are unreachable on the selected network.

The **Art-Net Universes** summary counts unique known Art-Net input and output Port-Addresses from discovered devices, including retained offline devices, independently of fixtures. Disabled inputs and sACN assignments are excluded. The Art-Net Devices window lists the binding, port direction, address and reported activity or node status; off ports, unknown bindings and unknown mappings are identified separately. Luminex API mappings are used when available; unknown API output mappings are not treated as Art-Net universe zero.

For detected LumiNode/LumiCore devices the main process reads `/api/IO`, each DMX port's `artrdm_candidates`, `/api/rdm/{port}/connected_devices` and `/api/rdm/uid?port={port}` over HTTP on the selected interface. The API's physical port lists are combined with ArtRdm GETs, using the port's `rdm_universe` for RDM traffic, independently of its displayed sACN/Art-Net source. A fixture omitted from a successfully read port list is marked offline; when it reappears, a fresh RDM response is required before it is shown online. Failed or unavailable lists are not treated as empty. API data may be incomplete or cached; fixtures are online only after an RDM response. If multiple candidate sources differ, the active universe is shown as unknown. API errors are shown in Network Nodes and logged; password-protected APIs requiring non-default credentials are not yet supported. Raw RDM API responses appear in the main-process console.

For Luminex fixtures the application rechecks the port's RDM configuration and UID ownership over HTTP before each SET; if a shared universe makes ownership ambiguous or the API is unavailable, nothing is sent. The existing Art-Net discovery remains available for other nodes.

**Discover / Refresh** requests the existing table of devices; **Force full discovery** sends an ArtTodControl flush followed by an ArtTodRequest. The gateway performs discovery asynchronously and may initially return an empty TOD or TodNak; subsequent updates and background requests populate the list. Enable RDM on the gateway's output ports and allow time for its discovery. Art-Net packet diagnostics are written to the Electron main-process console (launch the app from a terminal), including raw ArtRdm packets, destination, Port-Address, transaction, UID, PID, invalid and unmatched replies, NACKs and timeouts. Timeout messages include counts of datagrams from the target node and malformed or unmatched ArtRdm packets; a datagram count can include unrelated node traffic. Universes are displayed as Net:Sub-Net:Universe.

Select fixtures and choose **Patch selected**. The wizard identifies the active fixture; Page Up/Down or Alt/Cmd + Left/Right navigate without changing its address or moving focus back to the address field. Enter queues a patch and immediately advances (except while a personality menu is open). Pending patches are shown in amber; only confirmed patches receive a checkmark, and failures are shown in red and reported even after the wizard closes. Identify changes are also queued in the background. The toolbar indicates pending RDM work, and changing the connection or clearing the list is disabled until it finishes. Keep the application running until the queue finishes. Address SETs wait up to 2.5 seconds for an acknowledgement. If it times out, a GET checks the actual address before retrying the SET once; if the address cannot be verified, the app reports that it may already have changed rather than retrying blindly. RDM packets remain serialized and spaced by at least 20 ms after the preceding response or timeout, so physical identify changes may lag behind the wizard. The next suggested address includes the current fixture footprint and optional gap. Closing the wizard queues identification off; failures are displayed.

Fixtures are sorted by label by default. Click a fixture row to select it, Shift-click to select a range in the current table order, or Cmd/Ctrl-click to toggle individual rows. Checkboxes remain available, including for offline rows. Labels and addresses are read-only in the table: right-click a row and choose **Edit label** to edit that one fixture, or use **Patch** to change addresses. Right-click a selected row to act on the selection, or another row to select it first. **Patch** requires all selected fixtures online. The **Set DMX Mode** submenu is offered only for online fixtures with matching manufacturer, model and complete mode lists. Batch mode changes stop on the first failure and report how many fixtures were changed.

The node and fixture summaries show online / discovered counts independently of table filters. Nodes are counted by physical device. When disconnected, online status is unavailable and shown as a dash. Use the fixture type dropdown to filter by a discovered manufacturer and model; it combines with the search, universe and node filters.

Hover over or focus a fixture's warning icon for a plain-language explanation of overlapping DMX addresses or RDM communication problems. Communication warnings appear beside the online status; detailed errors remain in the main-process console.

Right-click a fixture and choose **View sensors** to read its advertised RDM sensor definitions and values. Refresh reads them again; individual errors are shown in the dialog. The same dialog can read fixture-specific sensors through a manufacturer-specific PID (`0x8000`–`0xFFDF`): enter optional hexadecimal GET parameter bytes and the raw response is shown as hex and printable ASCII. Sensor reads are queued at background priority between operator commands. Fixtures without advertised standard sensors can still use a custom PID; simulator fixtures do not emulate sensors.

Use the toolbar **Database** selector to maintain separate local fixture histories for venues, tours, or racks. Select **+ New Database**, then right-click one or more fixtures to add them to the active database or any saved database. Enrolled fixtures are marked with a subtle DB badge. **Logs & Hours** opens a searchable database view with live/stored status, device and lamp operating hours, app-tracked online runtime, CSV export, database management, and an expandable event timeline. Databases are stored under Electron's `userData/databases` directory.

Tracked fixtures are polled during discovery and the 60-second background cycle for `DEVICE_HOURS` (`0x0400`), `LAMP_HOURS` (`0x0401`), and the current Device Label. Unsupported hour PIDs are remembered without disrupting other readings, while app runtime continues to supplement unavailable operating-hour counters. Simulator fixtures report deterministic operating and lamp hours that increment during simulator use.

The **Logs & Hours** button opens the database view in a separate application window. **Web Access** can optionally start a read-only HTTP view on the local network. The dialog lists the available IPv4 URLs; open one on another device while RDM Tool remains running, then search fixtures, switch databases, and inspect event timelines. Remote clients cannot issue RDM commands or modify/export databases. The web server is off by default and can be stopped from the same dialog.

On a connected network adapter, **sACN Viewer** opens a separate window for one multicast universe; open more windows from the toolbar or the **Window** menu to monitor multiple universes. It joins the multicast group on the selected interface; the wildcard UDP socket can also receive matching unicast traffic or multicast traffic delivered by the operating system from other interfaces. The source list shows each sender's IP, priority and status. Sources at the highest universe priority participate in a highest-takes-precedence merge per channel. Preview and synchronized sources are listed but excluded from output; non-DMX start-code packets are not displayed. Values clear when the stream expires. The listener is read-only and closes with the viewer or when the network connection changes.

**Art-Net Viewer** opens a separate window and displays the latest ArtDmx source on the selected interface. Open additional windows for other universes. Choose an advertised node universe or enter a 15-bit Port-Address manually. The viewer listens on the existing Art-Net socket and does not transmit DMX or advertise itself as an output node: configure the sender to send ArtDmx to this interface. Unicast traffic sent only to other nodes cannot be monitored. Stream loss clears the displayed values.

Both viewers show a universe list on the left. Expand a universe to see known senders, and double-click its heading or use its **Listen** button to monitor it. The list combines known node-port configurations with observed ArtDmx or sACN Universe Discovery announcements; the source labels distinguish configured inputs, announcements and observed traffic. sACN sources that do not send discovery announcements may only appear after their universe is selected or advertised by a node. Art-Net unicast sent only to other devices is not observable. The lists therefore do not guarantee that every network sender or universe will appear.

Both viewers include **Flicker Finder**: start it with a live stream to capture a snapshot. Channels above the snapshot are blue, channels below it are green, and channels that changed and returned to their snapshot value are red. Reset the snapshot or stop the finder in the viewer. The snapshot is discarded when the stream or connection is lost or the viewer is restarted.

**Identify off for all** attempts to turn off identify on every known fixture, regardless of the current selection or filter, and reports failures including offline fixtures. An identify SET can take effect even if its acknowledgement times out: the app verifies the actual state with a GET and retries a timed-out GET once. If verification fails, the state remains unverified and is marked in the table; use the row's identify button to attempt to switch it off.

The toolbar shows the 60-second background polling status. **Poll now** immediately starts the same discovery and fixture reachability checks without resetting the automatic schedule or sending a discovery flush. The button shows when a polling cycle is running. Network mode also sends an ArtPoll heartbeat every three seconds, as required by Art-Net. Discovery requests and fixture address checks run at low priority; an in-flight RDM request completes before operator SET/identify transactions, which take priority over subsequent background work. A fixture is retained and marked offline after two consecutive failed checks or two distinct TOD cycles omitting it; a successful RDM reply restores it. Nodes become offline after roughly two missed polling periods. Local address/personality changes show **Patched**, while a subsequently observed address change shows **Changed externally**. **Clear list** removes the cached nodes and fixtures; the next discovery or background poll rebuilds the list.

In simulator mode each row has **Sim offline/online** and **External +1** controls. They change the simulated device, not the table directly: use **Discover / Refresh** or wait for a background poll to observe the change. Two missed polls are needed to mark an offline fixture; one successful poll restores it. Clearing the list does not reset simulated device state.

```sh
npm test       # packet and simulator tests
npm run build  # type-check, build, and create an unpacked app for the host
npm run dist   # package for the host, in release/
```

## Releases

The [Releases](https://github.com/jannickvang/rdm-tool/releases) page contains
published builds. A tag push triggers tests and creates macOS DMGs for Apple
silicon and Intel, a Windows x64 NSIS installer, and a Linux x64 AppImage. A
GitHub release is published only after all builds succeed.

To publish a release, update the version in `package.json` and
`package-lock.json` (for example with `npm version 0.2.0 --no-git-tag-version`),
commit and push the changes, then push a matching tag:

```sh
git tag v0.2.0
git push origin v0.2.0
```

The tag must be exactly `v` followed by the package version; versions with a
hyphen are marked as prereleases. The workflow can also be started manually in
GitHub Actions to test packaging without publishing a release. Artifacts are
available from that workflow run.

Builds are unsigned and macOS builds are not notarized. macOS Gatekeeper and
Windows SmartScreen may warn or block installation; no signing credentials are
configured. Linux builds require a compatible desktop and system libraries;
the AppImage may need FUSE. Verify downloads and test on the target system.
Platform-specific packaging, signing and notarization require the appropriate
host tools and credentials.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
The project is licensed under the [MIT License](LICENSE); bundled dependencies
have their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
and included in the packaged application.

## Prototype limitations

- Physical gateway interoperability and packaged builds need further testing on each platform. Do not rely on this prototype for a live show without lab testing.
- The UI addresses only the root RDM device (sub-device 0). The packet encoder supports a sub-device field, but sub-device enumeration and control are not implemented.
- ArtRdm (0x8300) carries root-device requests and replies. ArtRdmSub (0x8400) is a separate compressed sub-device protocol and is not implemented.
- RDM ACK and NACK are handled; ACK_TIMER, queued messages and ACK_OVERFLOW are not yet supported and produce an explicit error. Some devices require these responses.
- The RDM controller UID uses a randomly generated device ID with the provisional `7FF0` manufacturer field. A production release needs a properly assigned ESTA manufacturer ID and a persistent unique controller UID.
- Offline entries are retained until **Clear list** or reconnection. Polling is serialized and a cycle can take longer than 60 seconds on large or unresponsive networks; overlapping cycles are skipped.
- Identify and SET commands can affect real lighting equipment. Use an isolated test network first. The simulator makes no network writes.

Art-Net packet layouts are based on the [Art-Net 4 specification](https://art-net.org.uk/downloads/art-net.pdf). RDM and Art-Net interoperability requires validation against the relevant standards and actual hardware.
