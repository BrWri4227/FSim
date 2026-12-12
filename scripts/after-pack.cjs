// electron-builder afterPack hook. dist:win runs with signAndEditExecutable=false
// (editing needs a signing toolkit that fails to unpack without symlink rights),
// which also skips stamping the exe icon — so do that here with rcedit.
const path = require('path')
const rcedit = require('rcedit')

exports.default = async (context) => {
  if (context.electronPlatformName !== 'win32' || process.platform !== 'win32') return
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
  await rcedit(exe, { icon: path.join(context.packager.projectDir, 'build', 'icon.ico') })
}
