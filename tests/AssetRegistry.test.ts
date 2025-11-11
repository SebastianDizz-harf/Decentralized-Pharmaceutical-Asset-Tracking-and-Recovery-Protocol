import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_ASSET_EXISTS = 101;
const ERR_INVALID_METADATA = 102;
const ERR_INVALID_BATCH_ID = 103;
const ERR_INVALID_EXPIRATION = 104;
const ERR_INVALID_MANUFACTURER = 105;
const ERR_INVALID_QUANTITY = 106;
const ERR_BATCH_SIZE_EXCEEDED = 107;
const ERR_ASSET_NOT_FOUND = 108;
const ERR_UPDATE_NOT_ALLOWED = 109;
const ERR_INVALID_STATUS = 110;
const ERR_MAX_ASSETS_EXCEEDED = 111;
const ERR_INVALID_SERIAL_FORMAT = 112;
const ERR_MINT_FEE_INSUFFICIENT = 113;
const ERR_ASSET_LOCKED = 114;
const ERR_INVALID_TEMPERATURE_RANGE = 115;
const ERR_INVALID_SHELF_LIFE = 116;

interface Asset {
  owner: string;
  batchId: string;
  serialNumber: string;
  manufacturer: string;
  expirationDate: number;
  quantity: number;
  status: string;
  metadata: string;
  temperatureRange: string;
  shelfLife: number;
  timestamp: number;
  locked: boolean;
}

interface AssetUpdate {
  updateBatchId: string;
  updateStatus: string;
  updateTimestamp: number;
  updater: string;
}

interface BatchDetail {
  batchId: string;
  serialNumber: string;
  manufacturer: string;
  expirationDate: number;
  quantity: number;
  status: string;
  metadata: string;
  temperatureRange: string;
  shelfLife: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class AssetRegistryMock {
  state: {
    assetCounter: number;
    maxAssets: number;
    mintFee: number;
    authorityPrincipal: string | null;
    defaultStatus: string;
    assets: Map<number, Asset>;
    assetsByBatch: Map<string, { id: number; count: number }>;
    assetUpdates: Map<number, AssetUpdate>;
  } = {
    assetCounter: 0,
    maxAssets: 50000,
    mintFee: 500,
    authorityPrincipal: null,
    defaultStatus: "active",
    assets: new Map(),
    assetsByBatch: new Map(),
    assetUpdates: new Map(),
  };

  blockHeight: number = 0;
  caller: string = "ST1TEST";
  authorities: Set<string> = new Set(["ST1TEST"]);
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      assetCounter: 0,
      maxAssets: 50000,
      mintFee: 500,
      authorityPrincipal: null,
      defaultStatus: "active",
      assets: new Map(),
      assetsByBatch: new Map(),
      assetUpdates: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.authorities = new Set(["ST1TEST"]);
    this.stxTransfers = [];
  }

  isVerifiedAuthority(principal: string): Result<boolean> {
    return { ok: true, value: this.authorities.has(principal) };
  }

  setAuthorityPrincipal(principalVal: string): Result<boolean> {
    if (principalVal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityPrincipal !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityPrincipal = principalVal;
    return { ok: true, value: true };
  }

  setMaxAssets(newMax: number): Result<boolean> {
    if (!this.state.authorityPrincipal) return { ok: false, value: false };
    this.state.maxAssets = newMax;
    return { ok: true, value: true };
  }

  setMintFee(newFee: number): Result<boolean> {
    if (!this.state.authorityPrincipal) return { ok: false, value: false };
    this.state.mintFee = newFee;
    return { ok: true, value: true };
  }

  registerAsset(
    batchId: string,
    serialNumber: string,
    manufacturer: string,
    expirationDate: number,
    quantity: number,
    status: string,
    metadata: string,
    temperatureRange: string,
    shelfLife: number
  ): Result<number> {
    if (this.state.assetCounter >= this.state.maxAssets) return { ok: false, value: ERR_MAX_ASSETS_EXCEEDED };
    if (!batchId || batchId.length < 5 || batchId.length > 64 || !batchId.includes("-")) return { ok: false, value: ERR_INVALID_BATCH_ID };
    if (!serialNumber || serialNumber.length !== 16) return { ok: false, value: ERR_INVALID_SERIAL_FORMAT };
    if (!manufacturer || manufacturer.length > 100) return { ok: false, value: ERR_INVALID_MANUFACTURER };
    if (expirationDate <= this.blockHeight) return { ok: false, value: ERR_INVALID_EXPIRATION };
    if (quantity <= 0 || quantity > 10000) return { ok: false, value: ERR_INVALID_QUANTITY };
    if (!["active", "expired", "recalled", "quarantined"].includes(status)) return { ok: false, value: ERR_INVALID_STATUS };
    if (!metadata || metadata.length > 1024) return { ok: false, value: ERR_INVALID_METADATA };
    if (!temperatureRange || temperatureRange.length > 32 || !temperatureRange.includes("-")) return { ok: false, value: ERR_INVALID_TEMPERATURE_RANGE };
    if (shelfLife > 365) return { ok: false, value: ERR_INVALID_SHELF_LIFE };
    if (this.state.assets.has(this.state.assetCounter)) return { ok: false, value: ERR_ASSET_EXISTS };
    if (!this.isVerifiedAuthority(this.caller).value) return { ok: false, value: ERR_UNAUTHORIZED };
    if (!this.state.authorityPrincipal) return { ok: false, value: ERR_UNAUTHORIZED };
    this.stxTransfers.push({ amount: this.state.mintFee, from: this.caller, to: this.state.authorityPrincipal });
    const batchEntry = this.state.assetsByBatch.get(batchId);
    if (batchEntry) {
      if (batchEntry.count + quantity > 1000) return { ok: false, value: ERR_BATCH_SIZE_EXCEEDED };
      this.state.assetsByBatch.set(batchId, { id: this.state.assetCounter, count: batchEntry.count + quantity });
    } else {
      this.state.assetsByBatch.set(batchId, { id: this.state.assetCounter, count: quantity });
    }
    const id = this.state.assetCounter;
    const asset: Asset = {
      owner: this.caller,
      batchId,
      serialNumber,
      manufacturer,
      expirationDate,
      quantity,
      status,
      metadata,
      temperatureRange,
      shelfLife,
      timestamp: this.blockHeight,
      locked: false,
    };
    this.state.assets.set(id, asset);
    this.state.assetCounter++;
    return { ok: true, value: id };
  }

  getAsset(id: number): Asset | null {
    return this.state.assets.get(id) || null;
  }

  getAssetByBatch(batchId: string): { id: number; count: number } | null {
    return this.state.assetsByBatch.get(batchId) || null;
  }

  batchRegisterAssets(batchDetails: BatchDetail[]): Result<number> {
    if (batchDetails.length > 10) return { ok: false, value: ERR_BATCH_SIZE_EXCEEDED };
    let currentId = this.state.assetCounter;
    for (const detail of batchDetails) {
      const result = this.registerAsset(
        detail.batchId,
        detail.serialNumber,
        detail.manufacturer,
        detail.expirationDate,
        detail.quantity,
        detail.status,
        detail.metadata,
        detail.temperatureRange,
        detail.shelfLife
      );
      if (!result.ok) return result;
      currentId++;
    }
    return { ok: true, value: this.state.assetCounter - batchDetails.length };
  }

  updateAssetStatus(id: number, newStatus: string): Result<boolean> {
    const asset = this.state.assets.get(id);
    if (!asset) return { ok: false, value: ERR_ASSET_NOT_FOUND };
    if (asset.owner !== this.caller) return { ok: false, value: ERR_UNAUTHORIZED };
    if (asset.locked) return { ok: false, value: ERR_ASSET_LOCKED };
    if (!["active", "expired", "recalled", "quarantined"].includes(newStatus)) return { ok: false, value: ERR_INVALID_STATUS };
    const updated: Asset = {
      ...asset,
      status: newStatus,
      timestamp: this.blockHeight,
    };
    this.state.assets.set(id, updated);
    this.state.assetUpdates.set(id, {
      updateBatchId: asset.batchId,
      updateStatus: newStatus,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  lockAsset(id: number): Result<boolean> {
    const asset = this.state.assets.get(id);
    if (!asset) return { ok: false, value: ERR_ASSET_NOT_FOUND };
    if (asset.owner !== this.caller) return { ok: false, value: ERR_UNAUTHORIZED };
    const updated: Asset = { ...asset, locked: true };
    this.state.assets.set(id, updated);
    return { ok: true, value: true };
  }

  getAssetUpdates(id: number): AssetUpdate | null {
    return this.state.assetUpdates.get(id) || null;
  }

  getAssetCount(): Result<number> {
    return { ok: true, value: this.state.assetCounter };
  }

  transferAsset(id: number, recipient: string): Result<boolean> {
    const asset = this.state.assets.get(id);
    if (!asset) return { ok: false, value: ERR_ASSET_NOT_FOUND };
    if (asset.locked) return { ok: false, value: ERR_ASSET_LOCKED };
    const updated: Asset = { ...asset, owner: recipient };
    this.state.assets.set(id, updated);
    return { ok: true, value: true };
  }

  isAssetRegistered(id: number): boolean {
    return this.state.assets.has(id);
  }
}

describe("AssetRegistry", () => {
  let contract: AssetRegistryMock;

  beforeEach(() => {
    contract = new AssetRegistryMock();
    contract.reset();
  });

  it("registers an asset successfully", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC, Provenance: Factory1",
      "2-8C",
      180
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const asset = contract.getAsset(0);
    expect(asset?.batchId).toBe("BATCH-12345");
    expect(asset?.serialNumber).toBe("SN12345678901234");
    expect(asset?.manufacturer).toBe("PharmaCorp");
    expect(asset?.expirationDate).toBe(1000);
    expect(asset?.quantity).toBe(50);
    expect(asset?.status).toBe("active");
    expect(asset?.metadata).toBe("Metadata: Lot#ABC, Provenance: Factory1");
    expect(asset?.temperatureRange).toBe("2-8C");
    expect(asset?.shelfLife).toBe(180);
    expect(asset?.locked).toBe(false);
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects non-authorized caller", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.caller = "ST2FAKE";
    contract.authorities = new Set();
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects registration without authority principal", () => {
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects invalid batch id", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "B123",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_BATCH_ID);
  });

  it("rejects invalid serial number format", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN123",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_SERIAL_FORMAT);
  });

  it("rejects invalid manufacturer", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_MANUFACTURER);
  });

  it("rejects invalid expiration date", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.blockHeight = 1001;
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_EXPIRATION);
  });

  it("rejects invalid quantity", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      0,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_QUANTITY);
  });

  it("rejects invalid status", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "invalid",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATUS);
  });

  it("rejects invalid metadata", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_METADATA);
  });

  it("rejects invalid temperature range", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "10C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_TEMPERATURE_RANGE);
  });

  it("rejects invalid shelf life", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      366
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_SHELF_LIFE);
  });

  it("batch registers assets successfully", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const batchDetails: BatchDetail[] = [
      {
        batchId: "BATCH-12345",
        serialNumber: "SN12345678901234",
        manufacturer: "PharmaCorp",
        expirationDate: 1000,
        quantity: 50,
        status: "active",
        metadata: "Metadata: Lot#ABC",
        temperatureRange: "2-8C",
        shelfLife: 180,
      },
      {
        batchId: "BATCH-67890",
        serialNumber: "SN56789012345678",
        manufacturer: "PharmaCorp",
        expirationDate: 1000,
        quantity: 30,
        status: "active",
        metadata: "Metadata: Lot#DEF",
        temperatureRange: "2-8C",
        shelfLife: 180,
      },
    ];
    const result = contract.batchRegisterAssets(batchDetails);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    expect(contract.state.assetCounter).toBe(2);
    expect(contract.stxTransfers.length).toBe(2);
  });

  it("rejects batch registration exceeding size", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const batchDetails: BatchDetail[] = new Array(11).fill({
      batchId: "BATCH-12345",
      serialNumber: "SN12345678901234",
      manufacturer: "PharmaCorp",
      expirationDate: 1000,
      quantity: 50,
      status: "active",
      metadata: "Metadata: Lot#ABC",
      temperatureRange: "2-8C",
      shelfLife: 180,
    });
    const result = contract.batchRegisterAssets(batchDetails);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_BATCH_SIZE_EXCEEDED);
  });

  it("updates asset status successfully", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    const result = contract.updateAssetStatus(0, "quarantined");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const asset = contract.getAsset(0);
    expect(asset?.status).toBe("quarantined");
    const update = contract.getAssetUpdates(0);
    expect(update?.updateStatus).toBe("quarantined");
    expect(update?.updater).toBe("ST1TEST");
  });

  it("rejects status update for non-existent asset", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.updateAssetStatus(99, "quarantined");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ASSET_NOT_FOUND);
  });

  it("rejects status update by non-owner", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    contract.caller = "ST3FAKE";
    const result = contract.updateAssetStatus(0, "quarantined");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects status update on locked asset", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    contract.lockAsset(0);
    const result = contract.updateAssetStatus(0, "quarantined");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ASSET_LOCKED);
  });

  it("locks an asset successfully", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    const result = contract.lockAsset(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const asset = contract.getAsset(0);
    expect(asset?.locked).toBe(true);
  });

  it("rejects lock for non-existent asset", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.lockAsset(99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ASSET_NOT_FOUND);
  });

  it("rejects lock by non-owner", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    contract.caller = "ST3FAKE";
    const result = contract.lockAsset(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("sets mint fee successfully", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    const result = contract.setMintFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.mintFee).toBe(1000);
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    expect(contract.stxTransfers[0]?.amount).toBe(1000);
  });

  it("rejects mint fee change without authority", () => {
    const result = contract.setMintFee(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("returns correct asset count", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    contract.registerAsset(
      "BATCH-67890",
      "SN56789012345678",
      "PharmaCorp",
      1000,
      30,
      "active",
      "Metadata: Lot#DEF",
      "2-8C",
      180
    );
    const result = contract.getAssetCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("transfers asset successfully", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    const result = contract.transferAsset(0, "ST3RECIPIENT");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const asset = contract.getAsset(0);
    expect(asset?.owner).toBe("ST3RECIPIENT");
  });

  it("rejects transfer of locked asset", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    contract.lockAsset(0);
    const result = contract.transferAsset(0, "ST3RECIPIENT");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ASSET_LOCKED);
  });

  it("parses asset parameters with Clarity types", () => {
    const batchId = stringAsciiCV("BATCH-12345");
    const serialNumber = stringAsciiCV("SN12345678901234");
    const manufacturer = stringAsciiCV("PharmaCorp");
    const expirationDate = uintCV(1000);
    const quantity = uintCV(50);
    expect(batchId.value).toBe("BATCH-12345");
    expect(serialNumber.value).toBe("SN12345678901234");
    expect(manufacturer.value).toBe("PharmaCorp");
    expect(expirationDate.value).toEqual(BigInt(1000));
    expect(quantity.value).toEqual(BigInt(50));
  });

  it("rejects max assets exceeded", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.state.maxAssets = 1;
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      50,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    const result = contract.registerAsset(
      "BATCH-67890",
      "SN56789012345678",
      "PharmaCorp",
      1000,
      30,
      "active",
      "Metadata: Lot#DEF",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_ASSETS_EXCEEDED);
  });

  it("sets authority principal successfully", () => {
    const result = contract.setAuthorityPrincipal("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityPrincipal).toBe("ST2TEST");
  });

  it("rejects invalid authority principal", () => {
    const result = contract.setAuthorityPrincipal("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("handles batch size exceeded in existing batch", () => {
    contract.setAuthorityPrincipal("ST2TEST");
    contract.registerAsset(
      "BATCH-12345",
      "SN12345678901234",
      "PharmaCorp",
      1000,
      600,
      "active",
      "Metadata: Lot#ABC",
      "2-8C",
      180
    );
    const result = contract.registerAsset(
      "BATCH-12345",
      "SN56789012345678",
      "PharmaCorp",
      1000,
      500,
      "active",
      "Metadata: Lot#DEF",
      "2-8C",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_BATCH_SIZE_EXCEEDED);
  });
});