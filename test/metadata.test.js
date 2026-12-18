const chai = require("chai");
const expect = chai.expect;

const { decodeMetadata, decodeUserComment } = require("../src/metadata");

const comment = (code, content) => [
  ...Buffer.from(code.padEnd(8, "\0"), "latin1"),
  ...content,
];

/**
 * Build a Canon MakerNote that starts at `base` in the original file
 */
function canonMakerNote({ bigEndian = false, footer = true } = {}) {
  const base = 946;
  const values = [
    [0x0007, 2, Buffer.from("Firmware Version 1.7.0\0\0")],
    [0x0009, 2, Buffer.alloc(32)],
    [0x000c, 4, Buffer.from(bigEndian ? [0, 0, 1, 2] : [2, 1, 0, 0])],
    [0x0095, 2, Buffer.from("RF24-105mm F4 L IS USM\0\0\0\x01junk")],
    [0x4001, 7, Buffer.alloc(50, 7)],
  ];
  const u16 = (n) => {
    const b = Buffer.alloc(2);
    bigEndian ? b.writeUInt16BE(n) : b.writeUInt16LE(n);
    return b;
  };
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    bigEndian ? b.writeUInt32BE(n) : b.writeUInt32LE(n);
    return b;
  };

  let offset = base + 2 + values.length * 12 + 4;
  const directory = [u16(values.length)];
  const data = [];
  for (const [tag, type, bytes] of values) {
    directory.push(u16(tag), u16(type), u32(type === 4 ? 1 : bytes.length));
    if (bytes.length > 4) {
      directory.push(u32(offset));
      data.push(bytes);
      offset += bytes.length;
    } else {
      directory.push(bytes);
    }
  }
  directory.push(u32(0));

  const end = footer
    ? [Buffer.from(bigEndian ? "MM\0*" : "II*\0", "latin1"), u32(base)]
    : [];
  return [...Buffer.concat([...directory, ...data, ...end])];
}

describe("metadata.js ", () => {
  describe("decodeUserComment ", () => {
    it("should decode ASCII and drop the padding", () => {
      const value = comment("ASCII", Buffer.from("Hello there\0\0\0"));
      expect(decodeUserComment(value)).to.equal("Hello there");
    });

    it("should decode UTF-16 in both byte orders", () => {
      for (const text of ["Hello", "Καλημέρα κόσμε"]) {
        const little = Buffer.from(text, "utf16le");
        const big = Buffer.from(little).swap16();
        expect(decodeUserComment(comment("UNICODE", little))).to.equal(text);
        expect(decodeUserComment(comment("UNICODE", big))).to.equal(text);
      }
    });

    it("should decode text without a character code", () => {
      expect(decodeUserComment([...Buffer.from("Καλημέρα")])).to.equal(
        "Καλημέρα"
      );
    });

    it("should report empty and binary comments", () => {
      expect(decodeUserComment(new Array(264).fill(0))).to.equal("(empty)");
      expect(decodeUserComment(comment("ASCII", [1, 2, 0, 3]))).to.equal(
        "(12 bytes, not decoded)"
      );
    });
  });

  describe("decodeMetadata ", () => {
    const expected = {
      Make: "Canon",
      "MakerNote FirmwareVersion": "Firmware Version 1.7.0",
      "MakerNote SerialNumber": 258,
      "MakerNote LensModel": "RF24-105mm F4 L IS USM",
    };

    it("should decode a Canon MakerNote", () => {
      for (const options of [{}, { bigEndian: true }, { footer: false }]) {
        const MakerNote = canonMakerNote(options);
        expect(decodeMetadata({ Make: "Canon", MakerNote })).to.deep.equal(
          expected
        );
      }
    });

    it("should not fail on truncated MakerNotes", () => {
      const note = canonMakerNote();
      for (let length = 0; length < note.length; length++) {
        const MakerNote = note.slice(0, length);
        expect(() => decodeMetadata({ Make: "Canon", MakerNote })).to.not.throw();
      }
    });

    it("should remove blank fields and padding", () => {
      const metadata = {
        OffsetTime: "\0\0\0\0\0\0",
        OffsetTimeDigitized: "+00:00",
        Artist: "Someone  \0",
      };
      expect(decodeMetadata(metadata)).to.deep.equal({
        OffsetTimeDigitized: "+00:00",
        Artist: "Someone",
      });
    });

    it("should decode UTF-8 text, or Windows-1252 if it is not UTF-8", () => {
      // exif.js returns one character per byte
      const asBytes = (text) => Buffer.from(text).toString("latin1");
      const metadata = {
        Artist: asBytes("ΓΙΑΝΝΗΣ"),
        ImageDescription: asBytes("Κυριακή\nΑττική 📷"),
        Copyright: "Andr\xe9",
      };
      expect(decodeMetadata(metadata)).to.deep.equal({
        Artist: "ΓΙΑΝΝΗΣ",
        ImageDescription: "Κυριακή\nΑττική 📷",
        Copyright: "André",
      });
    });

    it("should decode Windows and GPS texts", () => {
      const metadata = {
        XPTitle: [...Buffer.from("Εκλογές\0", "utf16le")],
        XPComment: [0, 0],
        GPSProcessingMethod: comment("ASCII", Buffer.from("GPS\0")),
        GPSAreaInformation: comment("UNICODE", Buffer.from("Αθήνα", "utf16le")),
      };
      expect(decodeMetadata(metadata)).to.deep.equal({
        XPTitle: "Εκλογές",
        GPSProcessingMethod: "GPS",
        GPSAreaInformation: "Αθήνα",
      });
    });

    it("should summarize other MakerNotes and keep the rest", () => {
      const metadata = { Make: "NIKON", MakerNote: [1, 2, 3], FNumber: 4.5 };
      expect(decodeMetadata(metadata)).to.deep.equal({
        Make: "NIKON",
        MakerNote: "(3 bytes, not decoded)",
        FNumber: 4.5,
      });
    });
  });
});
