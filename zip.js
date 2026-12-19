// Creates the package to upload to the Chrome Web Store from the built files
const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");
const { ZipFile } = require("yazl");

const folder = path.join(__dirname, "dist");
const zipName = "photosint.zip";

async function createZip() {
  const { version } = JSON.parse(
    fs.readFileSync(path.join(folder, "manifest.json"), "utf8")
  );

  const zip = new ZipFile();
  for (const entry of fs.readdirSync(folder, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    // paths inside a zip always use forward slashes
    const name = path.relative(folder, file).split(path.sep).join("/");
    zip.addFile(file, name);
  }
  zip.end();

  await pipeline(
    zip.outputStream,
    fs.createWriteStream(path.join(__dirname, zipName))
  );
  console.log(`Created ${zipName} (version ${version})`);
}

createZip().catch((error) => {
  console.error(`Could not create ${zipName}: ${error.message}`);
  process.exit(1);
});
