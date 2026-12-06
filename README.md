# RDM Tool

An Electron desktop prototype for Art-Net RDM discovery, fixture patching,
sensor inspection, and operating-hour tracking.

On first launch, the app starts in simulator mode with eight fixtures and two
simulated nodes. These are illustrative devices, not emulations of specific
vendor firmware.

## Contents

- [Run the application](#run-the-application)
- [Network discovery](#network-discovery)
- [Fixture management](#fixture-management)
- [Patching and RDM operations](#patching-and-rdm-operations)
- [Sensors and custom RDM PIDs](#sensors-and-custom-rdm-pids)
- [Fixture databases and operating hours](#fixture-databases-and-operating-hours)
- [Viewers and monitoring tools](#viewers-and-monitoring-tools)
- [Background polling](#background-polling)
- [Simulator](#simulator)
- [Build and test](#build-and-test)
- [Releases](#releases)
- [Prototype limitations](#prototype-limitations)

## Releases

Published builds are available on the
[Releases](https://github.com/jannickvang/rdm-tool/releases) page.

A tag push:

1. Runs the tests.
2. Creates macOS DMGs for Apple silicon and Intel.
3. Creates a Windows x64 NSIS installer.
4. Creates a Linux x64 AppImage.
5. Publishes a GitHub release only after all builds succeed.

### Creating a release

Update the version in `package.json` and `package-lock.json`, commit the change,
and push a matching tag:

```sh
npm version 0.3.1 --no-git-tag-version
git tag v0.3.1
git push origin v0.3.1
```

The tag must exactly match `v` plus the package version. Hyphenated versions are
treated as prereleases. The workflow can also be run manually in GitHub Actions
to test packaging without publishing.

Builds are unsigned, and macOS builds are not notarized. Gatekeeper and Windows
SmartScreen may warn or block installation. Linux AppImages may require FUSE.
Verify every download and test it on the target system.

Signing, notarization, and platform-specific packaging require the appropriate
host tools and credentials.

## Run the application

Requires Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Select an IPv4 adapter in the main toolbar to bind UDP port 6454 and use a real
network.

### Network requirements

- Allow UDP port 6454 through the firewall.
- Ensure no other application owns port 6454 on the selected adapter.
- The app sends ArtPoll to the adapter's subnet broadcast and standard Art-Net
  broadcasts.
- TOD and RDM requests use unicast.

The last selected adapter, or simulator mode, is restored on startup. If an
adapter becomes unavailable, the app does not silently connect to another
network. It stops the connection and marks retained fixtures and nodes as
offline because their live status can no longer be verified.

The adapter list refreshes every three seconds. The app retries the selected
adapter automatically when it returns; you can also reconnect manually or
select another adapter. Reconnection rebuilds the discovered list.

## Network discovery

### Discoveries and refreshes

- **Discover / Refresh** requests the existing device list.
- **Force full discovery** sends ArtTodControl followed by ArtTodRequest.
- **Poll now** runs the normal discovery and reachability checks immediately.
- **Clear list** removes cached nodes and fixtures. The next discovery or
  background poll rebuilds the list.

An Art-Net gateway performs discovery asynchronously. It may initially return
an empty TOD or TodNak. Enable RDM on the gateway's output ports and allow time
for discovery results to arrive.

### Network Nodes

Open **Tools → Network Nodes** to:

- View ArtPollReply bindings grouped by physical node.
- Inspect names, IP addresses, MAC addresses, ports, protocols, universes,
  cached RDM device counts, and last-seen status.
- Sort by name or IP.
- Click a node name to filter the fixture table.
- Click an IP address to open the node's web interface.
- Close the view by clicking outside it or pressing Escape.

Device counts include retained offline fixtures. Remove the node filter above
the fixture table to show all fixtures again.

### Art-Net Devices

Open **Tools → Art-Net Devices** to inspect ArtPoll responders, including
devices without RDM fixtures.

The window provides:

- Bindings grouped by physical device.
- Port direction, Port-Address, and reported activity.
- Live last-seen and online status.
- **Poll devices now** for an immediate ArtPoll.
- Separate indication of off, unknown, and unmapped ports.

Discovery depends on devices answering ArtPoll. Devices that are unreachable or
do not answer cannot be discovered.

The **Art-Net Universes** summary counts unique known input and output
Port-Addresses from discovered devices. It includes retained offline devices,
but excludes disabled inputs and sACN assignments.

### Luminex integration

For detected LumiNode/LumiCore devices, the main process reads:

- `/api/IO`
- Each port's `artrdm_candidates`
- `/api/rdm/{port}/connected_devices`
- `/api/rdm/uid?port={port}`

Requests are made over HTTP on the selected interface. API port mappings are
combined with ArtRdm GETs, while the port's `rdm_universe` is used for RDM
traffic independently of its displayed sACN/Art-Net source.

Important behavior:

- A fixture missing from a successfully read port list is marked offline.
- A returning fixture requires a fresh RDM reply before it is shown online.
- Failed or unavailable lists are not treated as empty.
- Multiple differing candidate sources produce an unknown active universe.
- API errors appear in Network Nodes and the main-process console.
- Password-protected APIs requiring custom credentials are not supported.

Before sending a SET to a Luminex fixture, the app rechecks the port's RDM
configuration and UID ownership. If a shared universe is ambiguous or the API
is unavailable, nothing is sent.

## Fixture management

Fixtures are sorted by label by default.

### Selection

- Click a row to select it.
- Shift-click to select a range in the current table order.
- Cmd/Ctrl-click to toggle individual rows.
- Checkboxes also work for offline rows.

Right-click a selected row to act on the selection. Right-clicking another row
selects it before opening the menu.

### Labels, patching, and modes

Labels and addresses are read-only in the main table:

- **Edit label** changes only the right-clicked fixture.
- **Patch** changes fixture addresses.
- Patching requires all selected fixtures to be online.
- **Set DMX Mode** is available only when selected online fixtures have matching
  manufacturer, model, and complete mode lists.
- Batch mode changes stop on the first error and report the completed count.

### Filtering and status

Search, universe/protocol, fixture type, and node filters can be combined.
The universe filter accepts protocol names or universe values. sACN ports with
an unknown assignment display **Unknown**, rather than an invented address.

Node and fixture summaries show online and discovered counts independently of
filters. Nodes are counted by physical device.

Hover or focus a fixture warning icon for:

- DMX address overlaps.
- RDM communication problems.
- Reachability errors.
- Incomplete fixture details.

Detailed technical errors remain in the Electron main-process console.

## Patching and RDM operations

Select fixtures and choose **Patch selected**.

### Patch wizard controls

- The active fixture is identified automatically.
- Page Up/Down or Alt/Cmd + Left/Right navigate between fixtures.
- Enter queues a patch and advances, except while a personality menu is open.
- Pending patches are amber.
- Confirmed patches receive a checkmark.
- Failures are red and remain reported after the wizard closes.

Identification and patch operations are queued. Connection changes and list
clearing are disabled while background RDM work is pending. Keep the application
running until the queue finishes.

### Address safety

Address SETs wait up to 2.5 seconds for acknowledgement. After a timeout:

1. A GET checks the fixture's actual address.
2. The SET is retried once if needed.
3. If verification remains impossible, the app reports that the address may
   already have changed instead of retrying blindly.

The next suggested address includes the fixture footprint and optional gap.

RDM packets are serialized and spaced by at least 20 ms after the preceding
response or timeout. Physical identify changes may therefore lag slightly
behind the wizard. Closing the wizard queues identification off; failures are
shown in the UI.

### Identify

**Identify off for all** affects every known fixture, regardless of selection or
filters, and reports failures for offline fixtures too.

If an identify SET acknowledgement times out, the app:

1. Reads the actual state.
2. Retries a timed-out GET once.
3. Marks the state as unverified if it cannot be confirmed.

Use the row's identify button to attempt to switch an unverified fixture off.

## Sensors and custom RDM PIDs

Right-click a fixture and select **View sensors** to read standard RDM sensor
definitions and values.

The sensor dialog:

- Reads all advertised sensor definitions and values.
- Shows individual failures without stopping the remaining reads.
- Supports **Refresh**.
- Queues sensor reads at background priority.

The same dialog can read manufacturer-specific fixture sensors through a PID in
the range `0x8000`–`0xFFDF`.

Enter optional GET parameter bytes in hexadecimal. The raw response is displayed
as:

- Hexadecimal bytes.
- Printable ASCII characters.

Fixtures with no advertised standard sensors can still use a custom PID.
Simulator fixtures do not emulate RDM sensors.

## Fixture databases and operating hours

Open the native **Database** menu in the application menu bar to manage:

- The active database.
- New databases.
- **Logs & Hours**.
- LAN web access.

Databases are stored as structured JSON files under:

```text
app.getPath('userData')/databases/
```

This allows separate histories for venues, tours, racks, or locations.

### Enrolling fixtures

Right-click one or more fixtures to:

- Add them to the active database.
- Add them directly to another existing database.
- Create a new database and enroll the selection.
- Remove them from the active database.

Enrolled fixtures show a subtle DB badge in the main fixture table.

### Stored information

Each tracked fixture includes:

- RDM UID.
- Latest label and label history.
- Manufacturer and model.
- `DEVICE_HOURS`.
- `LAMP_HOURS`.
- App-tracked online runtime.
- First-seen and last-seen timestamps.
- Online state.
- Timestamped event history.

### Operating-hour polling

Tracked fixtures are polled during discovery and the 60-second background
cycle for:

- `DEVICE_HOURS` (`0x0400`).
- `LAMP_HOURS` (`0x0401`).
- Current Device Label.

Unsupported PIDs are remembered without interrupting the rest of the
database update. When RDM hour counters are unavailable, tracked online
runtime continues to provide supplementary usage information.

History entries include:

- Added to database.
- Came online / went offline.
- Label changes.
- Device and lamp hour snapshots.

### Logs & Hours window

The database view opens in a separate application window.

It provides:

- Search by UID, label, manufacturer, or model.
- Current online fixtures and stored offline fixtures.
- Lamp burn hours.
- Device operating hours.
- App-tracked runtime.
- Last-seen status.
- Expandable event timelines.
- Database create, rename, activate, and delete actions.
- CSV export of fixture records and history.

### LAN web access

Use **Database → LAN Web Access** to optionally start a read-only HTTP view on
the local network.

The dialog displays available IPv4 URLs. Open one on another device while RDM
Tool remains running to:

- Switch databases.
- Search fixtures.
- View operating hours.
- Expand event timelines.

The page refreshes automatically. Remote clients cannot:

- Send RDM commands.
- Modify databases.
- Export CSV files.

The server is off by default and can be stopped from the same dialog.

## Viewers and monitoring tools

Open viewers from the native **Tools** menu.

### sACN Viewer

**Tools → sACN Viewer** opens a separate read-only window for one multicast
universe. Multiple viewer windows can monitor different universes.

The viewer:

- Joins the multicast group on the selected interface.
- Also accepts matching unicast delivered to the wildcard socket.
- Shows sender IP, name, priority, and synchronization/preview status.
- Excludes preview and synchronized sources from the output merge.
- Uses highest-priority sources for each channel.
- Ignores non-DMX start codes.
- Clears values when the stream expires.

### Art-Net Viewer

**Tools → Art-Net Viewer** displays the latest ArtDmx source on the selected
interface.

You can select an advertised universe or enter a 15-bit Port-Address manually.
The viewer:

- Does not transmit DMX.
- Does not advertise itself as an output node.
- Cannot observe unicast sent only to other devices.
- Clears values when the stream is lost.

Configure the sender to deliver ArtDmx to the selected interface.

### Universe list

Both viewers display a universe list:

- Expand a universe to inspect known senders.
- Double-click its heading or use **Listen** to monitor it.
- The list combines node configuration with observed ArtDmx and sACN Universe
  Discovery announcements.

Senders without discovery announcements may appear only after their universe is
selected or advertised by a node. The list does not guarantee complete
discovery of every network sender.

### Flicker Finder

Start **Flicker Finder** while receiving a live stream to capture a channel
snapshot:

- Blue: value is above the snapshot.
- Green: value is below the snapshot.
- Red: value changed and returned to the snapshot.

Reset or stop the finder inside the viewer. The snapshot is discarded when the
stream, connection, or viewer is restarted.

## Background polling

The toolbar displays the 60-second polling status.

### Polling behavior

- Network mode also sends an ArtPoll heartbeat every three seconds.
- Discovery and address checks run at low priority.
- Operator SET and identify transactions have priority over subsequent
  background tasks.
- Existing RDM requests complete before another request starts.
- Fixtures are marked offline after two consecutive failed checks or two
  distinct TOD cycles that omit them.
- A successful RDM reply restores a fixture.
- Nodes become offline after roughly two missed polling periods.

Local address or personality changes show **Patched**. A subsequently observed
address change shows **Changed externally**.

### Diagnostics

Art-Net packet diagnostics are written to the Electron main-process console.
Launch the app from a terminal to inspect them.

The log includes:

- Raw ArtRdm packets.
- Destination and Port-Address.
- Transaction, UID, and PID.
- Invalid or unmatched replies.
- NACKs and timeouts.

Timeouts include counts of datagrams from the target node and malformed or
unmatched ArtRdm packets. A datagram count can include unrelated node traffic.
Universes display as Net:Sub-Net:Universe.

## Simulator

Simulator fixtures provide:

- Realistic device and lamp hours that slowly increment.
- Online/offline controls.
- Simulated external address changes.

Use **Discover / Refresh**, or wait for the next background poll, to observe a
simulated change. It takes two missed polls to mark a fixture offline and one
successful poll to restore it.

Clearing the table does not reset simulated device state.

## Build and test

```sh
npm test       # Run the automated test suite
npm run build  # Type-check, build, and create an unpacked host build
npm run dist   # Package for the current host into release/
```

## Contributing and license

See:

- [CONTRIBUTING.md](CONTRIBUTING.md)
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- [MIT License](LICENSE)
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

Bundled dependencies have their own licenses. Notices are also included in the
packaged application.

## Prototype limitations

- Physical gateway interoperability and packaged builds need further testing.
  Do not rely on this prototype for a live show without lab testing.
- The UI controls only the root RDM device, sub-device 0.
- The packet encoder supports a sub-device field, but enumeration and control
  are not implemented.
- ArtRdm (`0x8300`) is supported. ArtRdmSub (`0x8400`) is not implemented.
- ACK and NACK responses are handled. ACK_TIMER, queued messages, and
  ACK_OVERFLOW are not yet supported and produce explicit errors.
- The controller uses a randomized RDM device ID with provisional manufacturer
  field `7FF0`. Production use needs an assigned ESTA manufacturer ID and a
  persistent unique controller UID.
- Offline entries remain until **Clear list** or reconnection.
- Polling is serialized. A cycle may take longer than 60 seconds on large or
  unresponsive networks; overlapping cycles are skipped.
- Identify and SET commands affect real lighting equipment. Use an isolated
  test network first.
- Simulator operations do not write to the network.

Art-Net packet layouts are based on the
[Art-Net 4 specification](https://art-net.org.uk/downloads/art-net.pdf).
Interoperability still requires validation against the relevant standards and
real hardware.
