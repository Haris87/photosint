const chai = require("chai");
const expect = chai.expect;

const format = require("../src/popup/format");

describe("format.js ", () => {
  it("should format dates with their time zone", () => {
    expect(format.formatDate("2026:12:18 11:40:49", "+02:00")).to.equal(
      "2026-12-18 11:40:49 (UTC+02:00)"
    );
    expect(format.formatDate("2026:12:18 11:40:49")).to.equal(
      "2026-12-18 11:40:49"
    );
    expect(format.formatDate("0000:00:00 00:00:00")).to.equal("");
    expect(format.formatDate(undefined)).to.equal("");
  });

  it("should format exposure times", () => {
    expect(format.formatExposure(0.002)).to.equal("1/500 s");
    expect(format.formatExposure(2.5)).to.equal("2.5 s");
    expect(format.formatExposure(undefined)).to.equal("");
  });

  it("should split labels into words", () => {
    expect(format.formatLabel("GPSLatitudeRef")).to.equal("GPS Latitude Ref");
    expect(format.formatLabel("MakerNote LensModel")).to.equal(
      "Maker Note Lens Model"
    );
  });

  it("should highlight only the available facts", () => {
    const exif = {
      Make: "Canon",
      Model: "Canon EOS R6m2",
      ExposureTime: 0.002,
      FNumber: 4.5,
      ISOSpeedRatings: 400,
      FocalLength: 24,
      UserComment: "(empty)",
    };
    expect(format.getHighlights(exif, null)).to.deep.equal([
      ["Camera", "Canon EOS R6m2"],
      ["Settings", "1/500 s · f/4.5 · ISO 400 · 24 mm"],
    ]);
    expect(
      format.getHighlights({ Make: "Apple", Model: "iPhone 15" }, [37.5, 23.75])
    ).to.deep.equal([
      ["Camera", "Apple iPhone 15"],
      ["Location", "37.50000, 23.75000"],
    ]);
  });

  it("should leave internal and empty fields out of the full list", () => {
    const exif = {
      ExifIFDPointer: 360,
      thumbnail: { blob: {} },
      CameraOwnerName: "",
      LensSpecification: [24, 105, null, null],
      Orientation: 1,
    };
    expect(format.getAllFields(exif)).to.deep.equal([
      ["Lens Specification", "24, 105, unknown, unknown"],
      ["Orientation", "1"],
    ]);
  });
});
