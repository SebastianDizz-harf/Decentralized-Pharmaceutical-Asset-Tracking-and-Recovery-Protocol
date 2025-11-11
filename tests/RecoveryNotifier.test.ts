import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 400;
const ERR_NO_RECOVERY = 401;
const ERR_INVALID_ASSET_ID = 402;
const ERR_LOW_CONFIDENCE = 403;
const ERR_NOTIFICATION_FAILED = 404;
const ERR_MAX_NOTIFICATIONS_EXCEEDED = 405;
const ERR_INVALID_RECIPIENT = 406;
const ERR_RETRY_LIMIT_EXCEEDED = 407;
const ERR_STATUS_NOT_PENDING = 408;
const ERR_INVALID_PRIORITY = 409;
const ERR_FEE_INSUFFICIENT = 410;
const ERR_ORACLE_NOT_VERIFIED = 411;
const ERR_VAULT_LOCK_FAILED = 412;
const ERR_ASSET_NOT_REGISTERED = 413;

interface Notification {
  assetId: number;
  owner: string;
  location: string;
  confidence: number;
  timestamp: number;
  status: string;
  priority: number;
  retryCount: number;
  notifier: string;
}

interface NotificationRetry {
  retryTimestamp: number;
  retryAttempt: number;
}

interface NotificationFee {
  feePaid: number;
  feeRecipient: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

interface Asset {
  owner: string;
  metadata: string;
  status: string;
}

interface OracleData {
  detectedLocation: string;
  confidence: number;
  timestamp: number;
}

class AssetRegistryMock {
  assets: Map<number, Asset> = new Map();
  getAsset(id: number): Result<Asset | null> {
    return { ok: true, value: this.assets.get(id) || null };
  }
}

class OracleFeedMock {
  oracleData: Map<number, OracleData> = new Map();
  getOracleData(id: number): Result<OracleData | null> {
    return { ok: true, value: this.oracleData.get(id) || null };
  }
}

class ClaimVaultMock {
  lockCalls: number[] = [];
  lockAsset(id: number): Result<boolean> {
    this.lockCalls.push(id);
    return { ok: true, value: true };
  }
}

class RecoveryNotifierMock {
  state: {
    nextNotificationId: number;
    maxNotifications: number;
    notificationFee: number;
    authorityContract: string | null;
    retryLimit: number;
    defaultPriority: number;
    notifications: Map<number, Notification>;
    notificationRetries: Map<number, NotificationRetry>;
    notificationFees: Map<number, NotificationFee>;
  } = {
    nextNotificationId: 0,
    maxNotifications: 5000,
    notificationFee: 500,
    authorityContract: null,
    retryLimit: 3,
    defaultPriority: 1,
    notifications: new Map(),
    notificationRetries: new Map(),
    notificationFees: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  assetRegistry: AssetRegistryMock;
  oracleFeed: OracleFeedMock;
  claimVault: ClaimVaultMock;

  constructor() {
    this.assetRegistry = new AssetRegistryMock();
    this.oracleFeed = new OracleFeedMock();
    this.claimVault = new ClaimVaultMock();
    this.reset();
  }

  reset() {
    this.state = {
      nextNotificationId: 0,
      maxNotifications: 5000,
      notificationFee: 500,
      authorityContract: null,
      retryLimit: 3,
      defaultPriority: 1,
      notifications: new Map(),
      notificationRetries: new Map(),
      notificationFees: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
    this.assetRegistry.assets.clear();
    this.oracleFeed.oracleData.clear();
    this.claimVault.lockCalls = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMaxNotifications(newMax: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newMax <= 0) return { ok: false, value: false };
    this.state.maxNotifications = newMax;
    return { ok: true, value: true };
  }

  setNotificationFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newFee < 0) return { ok: false, value: false };
    this.state.notificationFee = newFee;
    return { ok: true, value: true };
  }

  setRetryLimit(newLimit: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newLimit > 10) return { ok: false, value: false };
    this.state.retryLimit = newLimit;
    return { ok: true, value: true };
  }

  notifyRecovery(
    assetId: number,
    location: string,
    confidence: number,
    priority: number
  ): Result<number> {
    if (!this.state.authorityContract) return { ok: false, value: ERR_ORACLE_NOT_VERIFIED };
    if (this.state.nextNotificationId >= this.state.maxNotifications) return { ok: false, value: ERR_MAX_NOTIFICATIONS_EXCEEDED };
    if (assetId <= 0) return { ok: false, value: ERR_INVALID_ASSET_ID };
    if (confidence < 70) return { ok: false, value: ERR_LOW_CONFIDENCE };
    if (priority < 1 || priority > 5) return { ok: false, value: ERR_INVALID_PRIORITY };
    const assetResult = this.assetRegistry.getAsset(assetId);
    if (!assetResult.ok || !assetResult.value) return { ok: false, value: ERR_ASSET_NOT_REGISTERED };
    const oracleResult = this.oracleFeed.getOracleData(assetId);
    if (!oracleResult.ok || !oracleResult.value) return { ok: false, value: ERR_NO_RECOVERY };
    const oracleLocation = oracleResult.value.detectedLocation;
    if (location !== oracleLocation) return { ok: false, value: ERR_INVALID_ASSET_ID };
    const owner = assetResult.value.owner;
    this.stxTransfers.push({ amount: this.state.notificationFee, from: this.caller, to: this.state.authorityContract });
    const id = this.state.nextNotificationId;
    const notification: Notification = {
      assetId,
      owner,
      location,
      confidence,
      timestamp: this.blockHeight,
      status: "pending",
      priority,
      retryCount: 0,
      notifier: this.caller,
    };
    this.state.notifications.set(id, notification);
    this.state.notificationFees.set(id, {
      feePaid: this.state.notificationFee,
      feeRecipient: this.state.authorityContract!,
    });
    this.state.notificationRetries.set(id, {
      retryTimestamp: this.blockHeight,
      retryAttempt: 0,
    });
    const vaultResult = this.claimVault.lockAsset(assetId);
    if (!vaultResult.ok) return { ok: false, value: ERR_VAULT_LOCK_FAILED };
    this.state.nextNotificationId++;
    return { ok: true, value: id };
  }

  getNotification(id: number): Notification | null {
    return this.state.notifications.get(id) || null;
  }

  retryNotification(notificationId: number): Result<boolean> {
    const notif = this.state.notifications.get(notificationId);
    if (!notif) return { ok: false, value: false };
    if (notif.status !== "pending" && notif.status !== "retrying") return { ok: false, value: ERR_STATUS_NOT_PENDING };
    const retries = this.state.notificationRetries.get(notificationId);
    if (!retries) return { ok: false, value: false };
    if (retries.retryAttempt >= this.state.retryLimit) return { ok: false, value: ERR_RETRY_LIMIT_EXCEEDED };
    const newAttempt = retries.retryAttempt + 1;
    this.state.notificationRetries.set(notificationId, {
      retryTimestamp: this.blockHeight,
      retryAttempt: newAttempt,
    });
    this.state.notifications.set(notificationId, {
      ...notif,
      status: "retrying",
      retryCount: newAttempt,
    });
    return { ok: true, value: true };
  }

  confirmNotification(notificationId: number): Result<boolean> {
    const notif = this.state.notifications.get(notificationId);
    if (!notif) return { ok: false, value: false };
    if (this.caller !== notif.owner) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (notif.status !== "pending" && notif.status !== "retrying") return { ok: false, value: ERR_STATUS_NOT_PENDING };
    this.state.notifications.set(notificationId, {
      ...notif,
      status: "confirmed",
    });
    return { ok: true, value: true };
  }

  cancelNotification(notificationId: number): Result<boolean> {
    const notif = this.state.notifications.get(notificationId);
    if (!notif) return { ok: false, value: false };
    if (this.caller !== notif.owner) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.notifications.set(notificationId, {
      ...notif,
      status: "cancelled",
    });
    return { ok: true, value: true };
  }

  getNotificationCount(): Result<number> {
    return { ok: true, value: this.state.nextNotificationId };
  }

  isOracleAuthorized(oracle: string): Result<boolean> {
    return { ok: true, value: oracle === this.state.authorityContract };
  }
}

describe("RecoveryNotifier", () => {
  let contract: RecoveryNotifierMock;

  beforeEach(() => {
    contract = new RecoveryNotifierMock();
    contract.reset();
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects setting authority contract twice", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setAuthorityContract("ST3TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets max notifications successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setMaxNotifications(10000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.maxNotifications).toBe(10000);
  });

  it("rejects setting max notifications without authority", () => {
    const result = contract.setMaxNotifications(10000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets notification fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setNotificationFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.notificationFee).toBe(1000);
  });

  it("rejects setting notification fee without authority", () => {
    const result = contract.setNotificationFee(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets retry limit successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setRetryLimit(5);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.retryLimit).toBe(5);
  });

  it("rejects setting retry limit over 10 without authority", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setRetryLimit(11);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("creates notification successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    const result = contract.notifyRecovery(1, "WarehouseA", 80, 2);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const notif = contract.getNotification(0);
    expect(notif?.assetId).toBe(1);
    expect(notif?.owner).toBe("ST1OWNER");
    expect(notif?.location).toBe("WarehouseA");
    expect(notif?.confidence).toBe(80);
    expect(notif?.status).toBe("pending");
    expect(notif?.priority).toBe(2);
    expect(notif?.retryCount).toBe(0);
    expect(notif?.notifier).toBe("ST1TEST");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
    expect(contract.claimVault.lockCalls).toEqual([1]);
  });

  it("rejects notification without authority", () => {
    const result = contract.notifyRecovery(1, "WarehouseA", 80, 2);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_NOT_VERIFIED);
  });

  it("rejects notification with low confidence", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    const result = contract.notifyRecovery(1, "WarehouseA", 60, 2);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_LOW_CONFIDENCE);
  });

  it("rejects notification with invalid priority", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    const result = contract.notifyRecovery(1, "WarehouseA", 80, 6);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PRIORITY);
  });

  it("rejects notification with mismatched location", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    const result = contract.notifyRecovery(1, "WarehouseB", 80, 2);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ASSET_ID);
  });

  it("rejects notification without asset", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    const result = contract.notifyRecovery(1, "WarehouseA", 80, 2);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ASSET_NOT_REGISTERED);
  });

  it("rejects notification without oracle data", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    const result = contract.notifyRecovery(1, "WarehouseA", 80, 2);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NO_RECOVERY);
  });

  it("rejects notification at max limit", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxNotifications = 1;
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    const result = contract.notifyRecovery(2, "WarehouseB", 85, 1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_NOTIFICATIONS_EXCEEDED);
  });

  it("retries notification successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    const result = contract.retryNotification(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const notif = contract.getNotification(0);
    expect(notif?.status).toBe("retrying");
    expect(notif?.retryCount).toBe(1);
    const retries = contract.state.notificationRetries.get(0);
    expect(retries?.retryAttempt).toBe(1);
  });

  it("rejects retry for non-pending status", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    contract.state.notifications.set(0, { ...contract.getNotification(0)!, status: "confirmed" });
    const result = contract.retryNotification(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_STATUS_NOT_PENDING);
  });

  it("rejects retry over limit", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    contract.state.retryLimit = 1;
    contract.retryNotification(0);
    const result = contract.retryNotification(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_RETRY_LIMIT_EXCEEDED);
  });

  it("confirms notification successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST1OWNER";
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    const result = contract.confirmNotification(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const notif = contract.getNotification(0);
    expect(notif?.status).toBe("confirmed");
  });

  it("rejects confirm by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    const result = contract.confirmNotification(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects confirm for non-pending", () => {
    contract.caller = "ST1OWNER";
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    contract.state.notifications.set(0, { ...contract.getNotification(0)!, status: "cancelled" });
    const result = contract.confirmNotification(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_STATUS_NOT_PENDING);
  });

  it("cancels notification successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST1OWNER";
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    const result = contract.cancelNotification(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const notif = contract.getNotification(0);
    expect(notif?.status).toBe("cancelled");
  });

  it("rejects cancel by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.assetRegistry.assets.set(1, { owner: "ST1OWNER", metadata: "test", status: "active" });
    contract.oracleFeed.oracleData.set(1, { detectedLocation: "WarehouseA", confidence: 80, timestamp: 100 });
    contract.notifyRecovery(1, "WarehouseA", 80, 2);
    const result = contract.cancelNotification(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("checks oracle authorization correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.isOracleAuthorized("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.isOracleAuthorized("ST3TEST");
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("parses location with Clarity ascii", () => {
    const cv = stringAsciiCV("WarehouseA");
    expect(cv.value).toBe("WarehouseA");
  });

  it("parses parameters with Clarity types", () => {
    const assetId = uintCV(1);
    const confidence = uintCV(80);
    const priority = uintCV(2);
    expect(assetId.value).toEqual(BigInt(1));
    expect(confidence.value).toEqual(BigInt(80));
    expect(priority.value).toEqual(BigInt(2));
  });
});