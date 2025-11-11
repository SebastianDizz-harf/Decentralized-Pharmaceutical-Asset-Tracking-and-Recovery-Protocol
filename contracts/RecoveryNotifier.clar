(define-constant ERR-NOT-AUTHORIZED (err u400))
(define-constant ERR_NO_RECOVERY (err u401))
(define-constant ERR_INVALID_ASSET_ID (err u402))
(define-constant ERR_LOW_CONFIDENCE (err u403))
(define-constant ERR_NOTIFICATION_FAILED (err u404))
(define-constant ERR_MAX_NOTIFICATIONS_EXCEEDED (err u405))
(define-constant ERR_INVALID_RECIPIENT (err u406))
(define-constant ERR_RETRY_LIMIT_EXCEEDED (err u407))
(define-constant ERR_STATUS_NOT_PENDING (err u408))
(define-constant ERR_INVALID_PRIORITY (err u409))
(define-constant ERR_FEE_INSUFFICIENT (err u410))
(define-constant ERR_ORACLE_NOT_VERIFIED (err u411))
(define-constant ERR_VAULT_LOCK_FAILED (err u412))
(define-constant ERR_ASSET_NOT_REGISTERED (err u413))

(define-data-var next-notification-id uint u0)
(define-data-var max-notifications uint u5000)
(define-data-var notification-fee uint u500)
(define-data-var authority-contract (optional principal) none)
(define-data-var retry-limit uint u3)
(define-data-var default-priority uint u1)

(define-map notifications
  uint
  {
    asset-id: uint,
    owner: principal,
    location: (string-ascii 128),
    confidence: uint,
    timestamp: uint,
    status: (string-ascii 32),
    priority: uint,
    retry-count: uint,
    notifier: principal
  }
)

(define-map notification-retries
  uint
  {
    retry-timestamp: uint,
    retry-attempt: uint
  }
)

(define-map notification-fees
  uint
  {
    fee-paid: uint,
    fee-recipient: principal
  }
)

(define-read-only (get-notification (id uint))
  (map-get? notifications id)
)

(define-read-only (get-notification-retries (id uint))
  (map-get? notification-retries id)
)

(define-read-only (get-notification-fee (id uint))
  (map-get? notification-fees id)
)

(define-read-only (is-notification-pending (id uint))
  (let ((notif (unwrap-panic (map-get? notifications id))))
    (is-eq (get status notif) "pending")
  )
)

(define-private (validate-asset-id (id uint))
  (if (> id u0)
      (ok true)
      (err ERR_INVALID_ASSET_ID))
)

(define-private (validate-confidence (conf uint))
  (if (>= conf u70)
      (ok true)
      (err ERR_LOW_CONFIDENCE))
)

(define-private (validate-priority (prio uint))
  (if (and (<= prio u5) (>= prio u1))
      (ok true)
      (err ERR_INVALID_PRIORITY))
)

(define-private (validate-recipient (recip principal))
  (if (not (is-eq recip tx-sender))
      (ok true)
      (err ERR_INVALID_RECIPIENT))
)

(define-private (validate-oracle (oracle principal))
  (let ((auth (var-get authority-contract)))
    (if (and (is-some auth) (is-eq oracle (unwrap-panic auth)))
        (ok true)
        (err ERR_ORACLE_NOT_VERIFIED))
  )
)

(define-private (can-retry (id uint))
  (let (
        (notif (unwrap-panic (map-get? notifications id)))
        (retries (unwrap-panic (map-get? notification-retries id)))
      )
    (if (< (get retry-attempt retries) (var-get retry-limit))
        (ok true)
        (err ERR_RETRY_LIMIT_EXCEEDED))
  )
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (is-none (var-get authority-contract)) (err ERR_NOT-AUTHORIZED))
    (var-set authority-contract (some contract-principal))
    (ok true))
)

(define-public (set-max-notifications (new-max uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR_NOT-AUTHORIZED))
    (asserts! (> new-max u0) (err ERR_INVALID_ASSET_ID))
    (var-set max-notifications new-max)
    (ok true))
)

(define-public (set-notification-fee (new-fee uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR_NOT-AUTHORIZED))
    (asserts! (>= new-fee u0) (err ERR_FEE_INSUFFICIENT))
    (var-set notification-fee new-fee)
    (ok true))
)

(define-public (set-retry-limit (new-limit uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR_NOT-AUTHORIZED))
    (asserts! (<= new-limit u10) (err ERR_RETRY_LIMIT_EXCEEDED))
    (var-set retry-limit new-limit)
    (ok true))
)

(define-public (notify-recovery
  (asset-id uint)
  (location (string-ascii 128))
  (confidence uint)
  (priority uint)
)
  (let (
        (next-id (var-get next-notification-id))
        (current-max (var-get max-notifications))
        (auth (var-get authority-contract))
      )
    (asserts! (is-some auth) (err ERR_ORACLE_NOT_VERIFIED))
    (asserts! (< next-id current-max) (err ERR_MAX_NOTIFICATIONS_EXCEEDED))
    (try! (validate-asset-id asset-id))
    (try! (validate-confidence confidence))
    (try! (validate-priority priority))
    (let (
          (asset (contract-call? .asset-registry get-asset asset-id))
          (oracle-data (contract-call? .oracle-feed get-oracle-data asset-id))
        )
      (asserts! (is-some asset) (err ERR_ASSET_NOT_REGISTERED))
      (asserts! (is-some oracle-data) (err ERR_NO_RECOVERY))
      (let (
            (owner (get owner (unwrap-panic asset)))
            (oracle-location (get detected-location (unwrap-panic oracle-data)))
          )
        (asserts! (is-eq location oracle-location) (err ERR_INVALID_ASSET_ID))
        (try! (stx-transfer? (var-get notification-fee) tx-sender (unwrap-panic auth)))
        (map-set notifications next-id
          {
            asset-id: asset-id,
            owner: owner,
            location: location,
            confidence: confidence,
            timestamp: block-height,
            status: "pending",
            priority: priority,
            retry-count: u0,
            notifier: tx-sender
          }
        )
        (map-set notification-fees next-id
          {
            fee-paid: (var-get notification-fee),
            fee-recipient: (unwrap-panic auth)
          }
        )
        (map-set notification-retries next-id
          {
            retry-timestamp: block-height,
            retry-attempt: u0
          }
        )
        (print { event: "recovery-detected", notification-id: next-id, asset-id: asset-id, owner: owner, location: location })
        (try! (contract-call? .claim-vault lock-asset asset-id))
        (var-set next-notification-id (+ next-id u1))
        (ok next-id)
      )
    )
  )
)

(define-public (retry-notification (notification-id uint))
  (let (
        (notif (map-get? notifications notification-id))
        (retries (map-get? notification-retries notification-id))
      )
    (asserts! (is-some notif) (err ERR_NO_RECOVERY))
    (asserts! (is-pending (get status (unwrap-panic notif))) (err ERR_STATUS_NOT_PENDING))
    (try! (can-retry notification-id))
    (let (
          (current-retry (get retry-attempt (unwrap-panic retries)))
          (new-retry (+ current-retry u1))
        )
      (map-set notification-retries notification-id
        {
          retry-timestamp: block-height,
          retry-attempt: new-retry
        }
      )
      (map-set notifications notification-id
        {
          asset-id: (get asset-id (unwrap-panic notif)),
          owner: (get owner (unwrap-panic notif)),
          location: (get location (unwrap-panic notif)),
          confidence: (get confidence (unwrap-panic notif)),
          timestamp: (get timestamp (unwrap-panic notif)),
          status: "retrying",
          priority: (get priority (unwrap-panic notif)),
          retry-count: new-retry,
          notifier: (get notifier (unwrap-panic notif))
        }
      )
      (print { event: "notification-retry", notification-id: notification-id, attempt: new-retry })
      (ok true)
    )
  )
)

(define-public (confirm-notification (notification-id uint))
  (let ((notif (map-get? notifications notification-id)))
    (match notif
      n
        (begin
          (asserts! (is-eq tx-sender (get owner n)) (err ERR_NOT-AUTHORIZED))
          (asserts! (or (is-eq (get status n) "pending") (is-eq (get status n) "retrying")) (err ERR_STATUS_NOT_PENDING))
          (map-set notifications notification-id
            {
              asset-id: (get asset-id n),
              owner: (get owner n),
              location: (get location n),
              confidence: (get confidence n),
              timestamp: (get timestamp n),
              status: "confirmed",
              priority: (get priority n),
              retry-count: (get retry-count n),
              notifier: (get notifier n)
            }
          )
          (print { event: "notification-confirmed", notification-id: notification-id })
          (ok true)
        )
      (err ERR_NO_RECOVERY)
    )
  )
)

(define-public (cancel-notification (notification-id uint))
  (let ((notif (map-get? notifications notification-id)))
    (match notif
      n
        (begin
          (asserts! (is-eq tx-sender (get owner n)) (err ERR_NOT-AUTHORIZED))
          (map-set notifications notification-id
            {
              asset-id: (get asset-id n),
              owner: (get owner n),
              location: (get location n),
              confidence: (get confidence n),
              timestamp: (get timestamp n),
              status: "cancelled",
              priority: (get priority n),
              retry-count: (get retry-count n),
              notifier: (get notifier n)
            }
          )
          (print { event: "notification-cancelled", notification-id: notification-id })
          (ok true)
        )
      (err ERR_NO_RECOVERY)
    )
  )
)

(define-read-only (get-notification-count)
  (ok (var-get next-notification-id))
)

(define-public (is-oracle-authorized (oracle principal))
  (ok (is-eq oracle (unwrap! (var-get authority-contract) (err ERR_NOT-AUTHORIZED))))
)