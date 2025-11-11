import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_INVALID_ORACLE = 300;
const ERR_DATA_MISMATCH = 301;
const ERR_INVALID_LOCATION = 302;
const ERR_INVALID_CONFIDENCE = 303;
const ERR_INVALID_ASSET_ID = 304;
const ERR_ORACLE_ALREADY_EXISTS = 305;
const ERR_ORACLE_NOT_FOUND = 306;
const ERR_MAX_ORACLES_EXCEEDED = 307;
const ERR_INVALID_THRESHOLD = 308;
const ERR_NOT_ADMIN = 309;
const ERR_FEED_ALREADY_EXISTS = 310;
const ERR_INVALID_TIMESTAMP = 311;

interface OracleData {
  addedAt: number;
  active: boolean;
}

interface FeedData {
  feedId: number;
  location: string;
  confidence: number;
  timestamp: number;
  oracle: string;
}

interface FeedHistory {
  assetId: number;
  location: string;
  confidence: number;
  timestamp: number;
  oracle: string;
}

interface OracleStats {
  totalSubmissions: number;
  lastSubmission: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class OracleFeedMock {
  state: {
    admin: string;
    maxOracles: number;
    confidenceThreshold: number;
    nextFeedId: number;
    authorizedOracles: Map<string, OracleData>;
    oracleFeeds: Map<number, FeedData>;
    feedHistory: Map<number, FeedHistory>;
    oracleSubmissions: Map<string, OracleStats>;
  } = {
    admin: "ST1ADMIN",
    maxOracles: 10,
    confidenceThreshold: 70,
    nextFeedId: 0,
    authorizedOracles: new Map(),
    oracleFeeds: new Map(),
    feedHistory: new Map(),
    oracleSubmissions: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1ORACLE";

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      admin: "ST1ADMIN",
      maxOracles: 10,
      confidenceThreshold: 70,
      nextFeedId: 0,
      authorizedOracles: new Map(),
      oracleFeeds: new Map(),
      feedHistory: new Map(),
      oracleSubmissions: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1ORACLE";
  }

  getAdmin(): string {
    return this.state.admin;
  }

  getMaxOracles(): number {
    return this.state.maxOracles;
  }

  getConfidenceThreshold(): number {
    return this.state.confidenceThreshold;
  }

  getAuthorizedOracle(oracle: string): OracleData | null {
    return this.state.authorizedOracles.get(oracle) || null;
  }

  getOracleFeed(assetId: number): FeedData | null {
    return this.state.oracleFeeds.get(assetId) || null;
  }

  getFeedHistory(feedId: number): FeedHistory | null {
    return this.state.feedHistory.get(feedId) || null;
  }

  getOracleStats(oracle: string): OracleStats | null {
    return this.state.oracleSubmissions.get(oracle) || null;
  }

  setAdmin(newAdmin: string): Result<boolean> {
    if (this.caller !== this.state.admin) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    this.state.admin = newAdmin;
    return { ok: true, value: true };
  }

  setMaxOracles(newMax: number): Result<boolean> {
    if (this.caller !== this.state.admin) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    if (newMax <= 0) {
      return { ok: false, value: ERR_INVALID_THRESHOLD };
    }
    this.state.maxOracles = newMax;
    return { ok: true, value: true };
  }

  setConfidenceThreshold(newThreshold: number): Result<boolean> {
    if (this.caller !== this.state.admin) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    if (newThreshold <= 0 || newThreshold > 100) {
      return { ok: false, value: ERR_INVALID_THRESHOLD };
    }
    this.state.confidenceThreshold = newThreshold;
    return { ok: true, value: true };
  }

  addAuthorizedOracle(oracle: string): Result<boolean> {
    if (this.caller !== this.state.admin) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    if (this.getAuthorizedOracle(oracle)) {
      return { ok: false, value: ERR_ORACLE_ALREADY_EXISTS };
    }
    const currentCount = Array.from(this.state.authorizedOracles.keys()).length;
    if (currentCount >= this.state.maxOracles) {
      return { ok: false, value: ERR_MAX_ORACLES_EXCEEDED };
    }
    this.state.authorizedOracles.set(oracle, {
      addedAt: this.blockHeight,
      active: true,
    });
    this.state.oracleSubmissions.set(oracle, {
      totalSubmissions: 0,
      lastSubmission: 0,
    });
    return { ok: true, value: true };
  }

  removeAuthorizedOracle(oracle: string): Result<boolean> {
    if (this.caller !== this.state.admin) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    const oracleData = this.getAuthorizedOracle(oracle);
    if (!oracleData) {
      return { ok: false, value: ERR_ORACLE_NOT_FOUND };
    }
    this.state.authorizedOracles.set(oracle, {
      ...oracleData,
      active: false,
    });
    return { ok: true, value: true };
  }

  toggleOracleStatus(oracle: string, active: boolean): Result<boolean> {
    if (this.caller !== this.state.admin) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    const oracleData = this.getAuthorizedOracle(oracle);
    if (!oracleData) {
      return { ok: false, value: ERR_ORACLE_NOT_FOUND };
    }
    this.state.authorizedOracles.set(oracle, {
      ...oracleData,
      active,
    });
    return { ok: true, value: true };
  }

  submitRecoveryData(
    assetId: number,
    location: string,
    confidence: number,
    timestamp: number
  ): Result<number> {
    if (location.length === 0 || location.length > 128) {
      return { ok: false, value: ERR_INVALID_LOCATION };
    }
    if (confidence <= 0 || confidence > 100) {
      return { ok: false, value: ERR_INVALID_CONFIDENCE };
    }
    if (assetId <= 0) {
      return { ok: false, value: ERR_INVALID_ASSET_ID };
    }
    if (timestamp < this.blockHeight) {
      return { ok: false, value: ERR_INVALID_TIMESTAMP };
    }
    const oracle = this.caller;
    const oracleData = this.getAuthorizedOracle(oracle);
    if (!oracleData || !oracleData.active) {
      return { ok: false, value: ERR_INVALID_ORACLE };
    }
    if (confidence < this.state.confidenceThreshold) {
      return { ok: false, value: ERR_DATA_MISMATCH };
    }
    if (this.getOracleFeed(assetId)) {
      return { ok: false, value: ERR_FEED_ALREADY_EXISTS };
    }
    const nextId = this.state.nextFeedId;
    const stats = this.getOracleStats(oracle) || { totalSubmissions: 0, lastSubmission: 0 };
    this.state.oracleFeeds.set(assetId, {
      feedId: nextId,
      location,
      confidence,
      timestamp,
      oracle,
    });
    this.state.feedHistory.set(nextId, {
      assetId,
      location,
      confidence,
      timestamp,
      oracle,
    });
    this.state.oracleSubmissions.set(oracle, {
      totalSubmissions: stats.totalSubmissions + 1,
      lastSubmission: timestamp,
    });
    this.state.nextFeedId++;
    return { ok: true, value: nextId };
  }

  updateFeedConfidence(assetId: number, newConfidence: number): Result<boolean> {
    const feed = this.getOracleFeed(assetId);
    if (!feed) {
      return { ok: false, value: ERR_INVALID_ASSET_ID };
    }
    const oracle = this.caller;
    if (oracle !== this.state.admin && oracle !== feed.oracle) {
      return { ok: false, value: ERR_NOT_ADMIN };
    }
    if (newConfidence <= 0 || newConfidence > 100) {
      return { ok: false, value: ERR_INVALID_CONFIDENCE };
    }
    this.state.oracleFeeds.set(assetId, {
      ...feed,
      confidence: newConfidence,
      timestamp: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  getTotalFeeds(): Result<number> {
    return { ok: true, value: this.state.nextFeedId };
  }

  getOracleCount(): number {
    return this.state.authorizedOracles.size;
  }
}

describe("OracleFeed", () => {
  let contract: OracleFeedMock;

  beforeEach(() => {
    contract = new OracleFeedMock();
    contract.reset();
    contract.caller = "ST1ORACLE";
    contract.blockHeight = 100;
  });

  it("adds authorized oracle successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.addAuthorizedOracle("ST1ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const oracleData = contract.getAuthorizedOracle("ST1ORACLE");
    expect(oracleData?.active).toBe(true);
    expect(oracleData?.addedAt).toBe(100);
    expect(contract.getOracleStats("ST1ORACLE")?.totalSubmissions).toBe(0);
  });

  it("rejects adding duplicate oracle", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    const result = contract.addAuthorizedOracle("ST1ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_ALREADY_EXISTS);
  });

  it("rejects adding oracle when max exceeded", () => {
    contract.caller = "ST1ADMIN";
    contract.state.maxOracles = 0;
    const result = contract.addAuthorizedOracle("ST1ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_ORACLES_EXCEEDED);
  });

  it("rejects add by non-admin", () => {
    const result = contract.addAuthorizedOracle("ST1ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_ADMIN);
  });

  it("submits recovery data successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.blockHeight = 100;
    const result = contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const feed = contract.getOracleFeed(1);
    expect(feed?.location).toBe("Warehouse A");
    expect(feed?.confidence).toBe(80);
    expect(feed?.timestamp).toBe(100);
    expect(feed?.oracle).toBe("ST1ORACLE");
    const stats = contract.getOracleStats("ST1ORACLE");
    expect(stats?.totalSubmissions).toBe(1);
    expect(stats?.lastSubmission).toBe(100);
    const history = contract.getFeedHistory(0);
    expect(history?.assetId).toBe(1);
  });

  it("rejects submit by unauthorized oracle", () => {
    const result = contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ORACLE);
  });

  it("rejects submit with low confidence", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    const result = contract.submitRecoveryData(1, "Warehouse A", 60, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_DATA_MISMATCH);
  });

  it("rejects submit for existing feed", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    const result = contract.submitRecoveryData(1, "Warehouse B", 90, 101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_FEED_ALREADY_EXISTS);
  });

  it("rejects invalid location length", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    const result = contract.submitRecoveryData(1, "A".repeat(129), 80, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects invalid confidence", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    const result = contract.submitRecoveryData(1, "Warehouse A", 101, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CONFIDENCE);
  });

  it("rejects invalid asset id", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    const result = contract.submitRecoveryData(0, "Warehouse A", 80, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ASSET_ID);
  });

  it("rejects invalid timestamp", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    const result = contract.submitRecoveryData(1, "Warehouse A", 80, 99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_TIMESTAMP);
  });

  it("updates feed confidence successfully by oracle", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    const result = contract.updateFeedConfidence(1, 90);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const feed = contract.getOracleFeed(1);
    expect(feed?.confidence).toBe(90);
    expect(feed?.timestamp).toBe(100);
  });

  it("updates feed confidence by admin", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    contract.caller = "ST1ADMIN";
    const result = contract.updateFeedConfidence(1, 95);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const feed = contract.getOracleFeed(1);
    expect(feed?.confidence).toBe(95);
  });

  it("rejects update by unauthorized", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    contract.caller = "ST2FAKE";
    const result = contract.updateFeedConfidence(1, 90);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_ADMIN);
  });

  it("rejects update for non-existent feed", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.updateFeedConfidence(999, 90);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ASSET_ID);
  });

  it("rejects invalid update confidence", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    const result = contract.updateFeedConfidence(1, 101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CONFIDENCE);
  });

  it("toggles oracle status successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    const result = contract.toggleOracleStatus("ST1ORACLE", false);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const oracleData = contract.getAuthorizedOracle("ST1ORACLE");
    expect(oracleData?.active).toBe(false);
  });

  it("rejects toggle for non-existent oracle", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.toggleOracleStatus("ST2FAKE", true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_NOT_FOUND);
  });

  it("rejects toggle by non-admin", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.toggleOracleStatus("ST1ORACLE", false);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_ADMIN);
  });

  it("sets confidence threshold successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setConfidenceThreshold(80);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getConfidenceThreshold()).toBe(80);
  });

  it("rejects invalid threshold", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setConfidenceThreshold(101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_THRESHOLD);
  });

  it("sets max oracles successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setMaxOracles(20);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getMaxOracles()).toBe(20);
  });

  it("rejects invalid max oracles", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setMaxOracles(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_THRESHOLD);
  });

  it("sets admin successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setAdmin("ST2ADMIN");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getAdmin()).toBe("ST2ADMIN");
  });

  it("rejects set admin by non-admin", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setAdmin("ST2ADMIN");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_ADMIN);
  });

  it("returns total feeds correctly", () => {
    contract.caller = "ST1ADMIN";
    contract.addAuthorizedOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    contract.submitRecoveryData(1, "Warehouse A", 80, 100);
    contract.submitRecoveryData(2, "Warehouse B", 90, 101);
    const result = contract.getTotalFeeds();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("parses ascii string with Clarity", () => {
    const cv = stringAsciiCV("Warehouse A");
    expect(cv.value).toBe("Warehouse A");
  });

  it("parses uint with Clarity", () => {
    const cv = uintCV(80);
    expect(cv.value).toEqual(BigInt(80));
  });
});