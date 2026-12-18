const chai = require("chai");
const expect = chai.expect;

const { readRemoteMetadata } = require("../src/remote-image");

/**
 * Smallest JPEG with one EXIF tag, followed by `padding` bytes of image data
 */
function jpeg(make, padding = 0) {
  const text = Buffer.from(`${make}\0`);
  const tiff = Buffer.alloc(26);
  tiff.write("II*\0", 0, "latin1");
  tiff.writeUInt32LE(8, 4); // directory offset
  tiff.writeUInt16LE(1, 8); // number of tags
  tiff.writeUInt16LE(0x010f, 10); // Make
  tiff.writeUInt16LE(2, 12); // text
  tiff.writeUInt32LE(text.length, 14);
  tiff.writeUInt32LE(26, 18); // value offset
  const exif = Buffer.concat([Buffer.from("Exif\0\0"), tiff, text]);
  const header = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([header, exif, Buffer.alloc(padding)]);
}

describe("remote-image.js ", () => {
  const realFetch = global.fetch;
  let options;
  let body;
  let status;

  beforeEach(() => {
    status = 200;
    options = undefined;
    global.fetch = async (url, fetchOptions) => {
      options = fetchOptions;
      return new Response(body, { status });
    };
  });

  it("should read metadata without sending cookies", async () => {
    body = jpeg("Canon");
    const metadata = await readRemoteMetadata("https://example.com/a.jpg");
    expect(metadata.Make).to.equal("Canon");
    expect(options.credentials).to.equal("omit");
  });

  it("should stop downloading after the start of the file", async () => {
    let sent = 0;
    const chunk = 16 * 1024;
    body = new ReadableStream({
      pull(controller) {
        controller.enqueue(
          new Uint8Array(sent ? chunk : jpeg("Canon", chunk))
        );
        sent += chunk;
      },
    });
    const metadata = await readRemoteMetadata("https://example.com/big.jpg");
    expect(metadata.Make).to.equal("Canon");
    expect(sent).to.be.below(200 * 1024);
  });

  it("should return nothing for other content, errors and protocols", async () => {
    body = "<html>private page</html>";
    expect(await readRemoteMetadata("https://example.com/")).to.equal(null);

    body = jpeg("Canon");
    status = 403;
    expect(await readRemoteMetadata("https://example.com/")).to.equal(null);

    options = undefined;
    expect(await readRemoteMetadata("file:///secret.jpg")).to.equal(null);
    expect(options).to.equal(undefined);
  });

  after(() => {
    global.fetch = realFetch;
  });
});
