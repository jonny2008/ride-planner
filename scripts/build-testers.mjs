// The Windows installer for testers: the same app without the services that need a developer key. See TESTERS in server/name.js.
// It installs over the owner's own copy, because both are the same app to Windows, so don't open it on the owner's computer.
import { Platform, build } from 'electron-builder';

await build({ targets: Platform.WINDOWS.createTarget('nsis', 1), publish: 'never', config: { extraMetadata: { testers: true }, directories: { output: 'dist-testers' }, nsis: { artifactName: 'LegRoom-Testers-Setup-${version}.${ext}' } } }); // 1 is x64
