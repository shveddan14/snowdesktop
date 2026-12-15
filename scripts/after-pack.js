// Runs after electron-builder packs the app, before the .dmg is made.
// Mac: ad-hoc sign the whole bundle (we have no Apple certificate), so the app
//   isn't reported as "damaged" and users only need to clear the quarantine flag.
// Windows: put our icon and version info into the .exe. Pure JS (resedit),
//   so no Wine is needed when building on macOS or Linux.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function (context) {
  if (context.electronPlatformName === 'darwin') return signMacAdHoc(context);
  if (context.electronPlatformName === 'win32') return embedWinResources(context);
};

function signMacAdHoc(context) {
  if (process.platform !== 'darwin') return; // codesign only exists on macOS
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
}

async function embedWinResources(context) {
  const ResEdit = await import('resedit');
  const R = ResEdit.default || ResEdit;
  const info = context.packager.appInfo;
  const exePath = path.join(context.appOutDir, `${info.productFilename}.exe`);
  const exe = R.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = R.NtExecutableResource.from(exe);

  const iconFile = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.ico')));
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  const lang = groups.length ? groups[0].lang : 1033;
  const id = groups.length ? groups[0].id : 1;
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, iconFile.icons.map((i) => i.data));

  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [a, b, c] = info.version.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, lang);
  vi.setProductVersion(a, b, c, 0, lang);
  vi.setStringValues({ lang, codepage: 1200 }, {
    FileDescription: info.productName,
    ProductName: info.productName,
    CompanyName: info.productName,
    OriginalFilename: `${info.productFilename}.exe`,
    InternalName: info.productName,
    LegalCopyright: ''
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}
