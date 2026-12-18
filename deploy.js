const folder = "dist";

// credentials and IDs from the CI environment variables
const webStore = require("chrome-webstore-upload").default({
  extensionId: process.env.EXTENSION_ID,
  publisherId: process.env.PUBLISHER_ID,
  clientId: process.env.CLIENT_ID,
  clientSecret: process.env.CLIENT_SECRET,
  refreshToken: process.env.REFRESH_TOKEN,
});

async function deploy() {
  try {
    // given a directory, the uploader zips it automatically
    await webStore.uploadExisting(folder);
    console.log(`Successfully uploaded ${folder}`);
  } catch (error) {
    console.log(`Error while uploading ${folder}: ${error}`);
    process.exit(1);
  }

  try {
    await webStore.publish();
    console.log("Successfully published the newer version");
  } catch (error) {
    console.log(`Error while publishing uploaded extension: ${error}`);
    process.exit(1);
  }
}

deploy();
