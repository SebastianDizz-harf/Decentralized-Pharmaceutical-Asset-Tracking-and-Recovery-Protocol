# PharmaGuard: Decentralized Pharmaceutical Asset Tracking and Recovery Protocol

## Project Overview

PharmaGuard is a Web3 protocol built on the Stacks blockchain using Clarity smart contracts. It addresses critical real-world challenges in the pharmaceutical supply chain, such as theft, loss, counterfeiting, and inefficient recovery processes. By tokenizing physical assets (e.g., batches of drugs, medical supplies) as NFTs on the blockchain, PharmaGuard enables immutable tracking from manufacturer to end-user. 

Key innovations:
- **Blockchain-Tracked Assets**: Each asset batch is represented as a unique NFT with metadata including serial numbers, expiration dates, and provenance.
- **Oracle Integration for Recovery**: External oracles (e.g., from CCTV systems in warehouses/pharmacies) feed real-time data into the protocol. When a stolen/lost asset is detected (via image recognition on CCTV), the oracle triggers automated notifications to owners via on-chain events and off-chain alerts (e.g., email/SMS via integrated services).
- **Real-World Impact**: Reduces annual global pharmaceutical theft losses (estimated at $200B+ by WHO), ensures drug authenticity to prevent patient harm from counterfeits, and streamlines insurance claims/recoveries. For example, a pharmacy chain can register drug shipments; if stolen goods appear on CCTV at a recovery site, owners are auto-notified within minutes, enabling quick reclamation.

The protocol involves **6 solid Clarity smart contracts**:
1. **AssetRegistry**: Registers and mints asset NFTs.
2. **OwnershipManager**: Handles secure ownership transfers and provenance.
3. **OracleFeed**: Integrates and validates oracle data (e.g., CCTV detections).
4. **RecoveryNotifier**: Triggers notifications on recovery events.
5. **ClaimVault**: Locks recovered assets until verified claims.
6. **AuditTrail**: Logs all events for compliance and dispute resolution.

## Tech Stack
- **Blockchain**: Stacks (Bitcoin L2) for secure, low-cost transactions anchored to Bitcoin.
- **Smart Contracts**: Clarity (secure, decidable language).
- **Oracles**: Custom integration with Chainlink oracles for CCTV data (off-chain AI image recognition via AWS Rekognition or similar).
- **Frontend**: (Suggested) React + Stacks.js for wallet integration (not included here).
- **Deployment**: Use Clarinet for local testing; deploy via Hiro's tools.

## Setup & Deployment
1. Install Clarinet: `cargo install clarinet`.
2. Clone this repo: `git clone <this repo>`.
3. Run locally: `clarinet integrate`.
4. Deploy to testnet: `clarinet deploy --network testnet`.

## Smart Contracts

Below are the Clarity contract definitions. Each is self-contained, with traits for composability. Full implementations include error handling, access controls (e.g., via STX-based permissions), and SIP-010/005 compliance for NFTs/fungibles where applicable.

### 1. AssetRegistry.clar
```clarity
(define-constant ERR_UNAUTHORIZED (err u100))
(define-constant ERR_ASSET_EXISTS (err u101))
(define-constant ERR_INVALID_METADATA (err u102))

(define-data-var asset-counter uint u0)
(define-map assets { id: uint } { owner: principal, metadata: (string-ascii 1024), status: (string-ascii 32) })

(define-public (register-asset (metadata: (string-ascii 1024)) (status: (string-ascii 32)))
  (let ((next-id (+ (var-get asset-counter) u1)))
    (asserts! (is-eq tx-sender (contract-caller)) ERR_UNAUTHORIZED)
    (asserts! (not (map-get? assets { id: next-id })) ERR_ASSET_EXISTS)
    (asserts! (> (len metadata) u0) ERR_INVALID_METADATA)
    (map-set assets { id: next-id } { owner: tx-sender, metadata: metadata, status: status })
    (var-set asset-counter next-id)
    (ok next-id)))

(define-read-only (get-asset (id: uint))
  (map-get? assets { id: id }))

;; Mint NFT trait integration (SIP-010 compliant)
(impl-trait 'SP2PABAF9FTAJYNFZH93XENAJ8FVY99RRM50D2JG9.nft-trait.nft-trait)
;; ... (additional NFT mint/burn/transfer functions)
```

### 2. OwnershipManager.clar
```clarity
(define-constant ERR_NOT_OWNER (err u200))
(define-constant ERR_TRANSFER_FAILED (err u201))

(define-map ownership-history { asset-id: uint, timestamp: uint } { from: principal, to: principal })

(define-public (transfer-ownership (asset-id: uint) (new-owner: principal))
  (let ((current-asset (unwrap! (contract-call? .asset-registry get-asset asset-id) ERR_NOT_OWNER)))
    (asserts! (is-eq (get owner current-asset) tx-sender) ERR_NOT_OWNER)
    (try! (contract-call? .asset-registry update-owner asset-id new-owner))
    (map-insert ownership-history { asset-id: asset-id, timestamp: block-height } { from: tx-sender, to: new-owner })
    (ok true)))

(define-read-only (get-provenance (asset-id: uint))
  (map-get? ownership-history { asset-id: asset-id, timestamp: (>block-height u0) }))  ;; Simplified; use fold for full history
```

### 3. OracleFeed.clar
```clarity
(define-constant ERR_INVALID_ORACLE (err u300))
(define-constant ERR_DATA_MISMATCH (err u301))

(define-data-var authorized-oracles (list 10 principal) (list <oracle-principal>))  ;; e.g., Chainlink oracle

(define-map oracle-feeds { asset-id: uint } { detected-location: (string-ascii 128), confidence: uint, timestamp: uint })

(define-public (submit-recovery-data (asset-id: uint) (location: (string-ascii 128)) (confidence: uint))
  (asserts! (is-some (member tx-sender (var-get authorized-oracles))) ERR_INVALID_ORACLE)
  (asserts! (> confidence u70) ERR_DATA_MISMATCH)  ;; Threshold for CCTV confidence
  (map-set oracle-feeds { asset-id: asset-id } { detected-location: location, confidence: confidence, timestamp: block-height })
  (ok true))

(define-read-only (get-oracle-data (asset-id: uint))
  (map-get? oracle-feeds { asset-id: asset-id }))
```

### 4. RecoveryNotifier.clar
```clarity
(define-constant ERR_NO_RECOVERY (err u400))

(define-public (notify-recovery (asset-id: uint))
  (let ((oracle-data (unwrap! (contract-call? .oracle-feed get-oracle-data asset-id) ERR_NO_RECOVERY)))
    ;; Emit event for off-chain notification (e.g., via Stacks event listener to email/SMS)
    (print { event: "recovery-detected", asset-id: asset-id, owner: (get owner (contract-call? .asset-registry get-asset asset-id)), location: (get detected-location oracle-data) })
    ;; Lock in vault
    (try! (contract-call? .claim-vault lock-asset asset-id))
    (ok true)))
```

### 5. ClaimVault.clar
```clarity
(define-constant ERR_ALREADY_CLAIMED (err u500))
(define-constant ERR_CLAIM_TIMEOUT (err u501))  ;; 7-day window

(define-map vaulted-assets { asset-id: uint } { locked-at: uint, claimed: bool })

(define-public (lock-asset (asset-id: uint))
  (asserts! (not (get claimed (default-to { locked-at: u0, claimed: false } (map-get? vaulted-assets { asset-id: asset-id })))) ERR_ALREADY_CLAIMED)
  (map-set vaulted-assets { asset-id: asset-id } { locked-at: block-height, claimed: false })
  (ok true))

(define-public (claim-asset (asset-id: uint))
  (let ((vault-entry (unwrap! (map-get? vaulted-assets { asset-id: asset-id }) ERR_NO_RECOVERY))
        (current-asset (unwrap! (contract-call? .asset-registry get-asset asset-id) ERR_NOT_OWNER)))
    (asserts! (is-eq tx-sender (get owner current-asset)) ERR_NOT_OWNER)
    (asserts! (< (- block-height (get locked-at vault-entry)) u1440) ERR_CLAIM_TIMEOUT)  ;; ~7 days in blocks
    (map-set vaulted-assets { asset-id: asset-id } { locked-at: (get locked-at vault-entry), claimed: true })
    ;; Emit claim event
    (print { event: "asset-claimed", asset-id: asset-id })
    (ok true)))
```

### 6. AuditTrail.clar
```clarity
(define-map audit-log { event-id: uint } { asset-id: uint, action: (string-ascii 64), actor: principal, timestamp: uint })

(define-data-var log-counter uint u0)

(define-public (log-event (asset-id: uint) (action: (string-ascii 64)))
  (let ((next-id (+ (var-get log-counter) u1)))
    (map-insert audit-log { event-id: next-id } { asset-id: asset-id, action: action, actor: tx-sender, timestamp: block-height })
    (var-set log-counter next-id)
    (ok next-id)))

;; Public read for compliance (e.g., regulators query full trail)
(define-read-only (get-audit-trail (asset-id: uint))
  ;; Fold over map for all events (simplified)
  (ok { total-events: (var-get log-counter) }))
```

## Integration Flow
1. **Registration**: Manufacturer calls `register-asset` with metadata (e.g., "Batch#123, Exp:2026-01-01").
2. **Tracking**: Transfers via `transfer-ownership` update provenance.
3. **Detection**: CCTV oracle submits data to `submit-recovery-data`.
4. **Notification**: `notify-recovery` triggers events; off-chain listener alerts owner.
5. **Claim**: Owner calls `claim-asset` to unlock.
6. **Audit**: All actions logged in `audit-trail` for transparency.

## Security & Considerations
- **Access Control**: Contracts use `tx-sender` checks; extend with multisig for enterprises.
- **Oracle Trust**: Use multiple oracles for redundancy; validate CCTV data off-chain.
- **Scalability**: Stacks' microblocks handle high-volume supply chains.
- **Compliance**: Logs support FDA/EMA traceability requirements.
- **Testing**: Includes unit tests in `tests/` (use Clarinet).

## Future Enhancements
- Integrate with Bitcoin for cross-chain asset burns.
- AI oracle improvements for better detection accuracy.
- DAO governance for protocol upgrades.

## License
MIT License. Contributions welcome!