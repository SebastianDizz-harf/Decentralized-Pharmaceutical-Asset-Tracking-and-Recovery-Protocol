(define-constant ERR-UNAUTHORIZED (err u100))
(define-constant ERR-ASSET-EXISTS (err u101))
(define-constant ERR-INVALID-METADATA (err u102))
(define-constant ERR-INVALID-BATCH-ID (err u103))
(define-constant ERR-INVALID-EXPIRATION (err u104))
(define-constant ERR-INVALID-MANUFACTURER (err u105))
(define-constant ERR-INVALID-QUANTITY (err u106))
(define-constant ERR-BATCH-SIZE-EXCEEDED (err u107))
(define-constant ERR-ASSET-NOT-FOUND (err u108))
(define-constant ERR-UPDATE-NOT-ALLOWED (err u109))
(define-constant ERR-INVALID-STATUS (err u110))
(define-constant ERR-MAX-ASSETS-EXCEEDED (err u111))
(define-constant ERR-INVALID-SERIAL-FORMAT (err u112))
(define-constant ERR-MINT-FEE-INSUFFICIENT (err u113))
(define-constant ERR-ASSET-LOCKED (err u114))
(define-constant ERR-INVALID-TEMPERATURE-RANGE (err u115))
(define-constant ERR-INVALID-SHELF-LIFE (err u116))

(define-data-var asset-counter uint u0)
(define-data-var max-assets uint u50000)
(define-data-var mint-fee uint u500)
(define-data-var authority-principal (optional principal) none)
(define-data-var default-status (string-ascii 32) "active")

(define-map assets
  { id: uint }
  {
    owner: principal,
    batch-id: (string-ascii 64),
    serial-number: (string-ascii 32),
    manufacturer: (string-ascii 100),
    expiration-date: uint,
    quantity: uint,
    status: (string-ascii 32),
    metadata: (string-ascii 1024),
    temperature-range: (string-ascii 32),
    shelf-life: uint,
    timestamp: uint,
    locked: bool
  }
)

(define-map assets-by-batch
  (string-ascii 64)
  { id: uint, count: uint }
)

(define-map asset-updates
  { id: uint }
  {
    update-batch-id: (string-ascii 64),
    update-status: (string-ascii 32),
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-asset (id uint))
  (map-get? assets { id: id })
)

(define-read-only (get-asset-by-batch (batch-id (string-ascii 64)))
  (map-get? assets-by-batch batch-id)
)

(define-read-only (is-asset-registered (id uint))
  (is-some (map-get? assets { id: id }))
)

(define-read-only (get-asset-count)
  (ok (var-get asset-counter))
)

(define-private (validate-batch-id (batch (string-ascii 64)))
  (if (and (> (len batch) u4) (<= (len batch) u64) (contains batch "-"))
      (ok true)
      (err ERR-INVALID-BATCH-ID))
)

(define-private (validate-serial-number (serial (string-ascii 32)))
  (if (and (> (len serial) u0) (<= (len serial) u32) (is-eq (len serial) u16))
      (ok true)
      (err ERR-INVALID-SERIAL-FORMAT))
)

(define-private (validate-manufacturer (manuf (string-ascii 100)))
  (if (and (> (len manuf) u0) (<= (len manuf) u100))
      (ok true)
      (err ERR-INVALID-MANUFACTURER))
)

(define-private (validate-expiration (exp uint))
  (if (> exp block-height)
      (ok true)
      (err ERR-INVALID-EXPIRATION))
)

(define-private (validate-quantity (qty uint))
  (if (and (> qty u0) (<= qty u10000))
      (ok true)
      (err ERR-INVALID-QUANTITY))
)

(define-private (validate-metadata (meta (string-ascii 1024)))
  (if (and (> (len meta) u0) (<= (len meta) u1024))
      (ok true)
      (err ERR-INVALID-METADATA))
)

(define-private (validate-status (st (string-ascii 32)))
  (if (or (is-eq st "active") (is-eq st "expired") (is-eq st "recalled") (is-eq st "quarantined"))
      (ok true)
      (err ERR-INVALID-STATUS))
)

(define-private (validate-temperature-range (temp (string-ascii 32)))
  (if (and (> (len temp) u0) (<= (len temp) u32) (contains temp "-"))
      (ok true)
      (err ERR-INVALID-TEMPERATURE-RANGE))
)

(define-private (validate-shelf-life (life uint))
  (if (<= life u365)
      (ok true)
      (err ERR-INVALID-SHELF-LIFE))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-UNAUTHORIZED))
)

(define-public (set-authority-principal (principal-val principal))
  (begin
    (try! (validate-principal principal-val))
    (asserts! (is-none (var-get authority-principal)) (err ERR-UNAUTHORIZED))
    (var-set authority-principal (some principal-val))
    (ok true)
  )
)

(define-public (set-max-assets (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-UNAUTHORIZED))
    (asserts! (is-some (var-get authority-principal)) (err ERR-UNAUTHORIZED))
    (var-set max-assets new-max)
    (ok true)
  )
)

(define-public (set-mint-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-UNAUTHORIZED))
    (asserts! (is-some (var-get authority-principal)) (err ERR-UNAUTHORIZED))
    (var-set mint-fee new-fee)
    (ok true)
  )
)

(define-public (register-asset
  (batch-id (string-ascii 64))
  (serial-number (string-ascii 32))
  (manufacturer (string-ascii 100))
  (expiration-date uint)
  (quantity uint)
  (status (string-ascii 32))
  (metadata (string-ascii 1024))
  (temperature-range (string-ascii 32))
  (shelf-life uint)
)
  (let (
        (next-id (var-get asset-counter))
        (current-max (var-get max-assets))
        (auth (var-get authority-principal))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-ASSETS-EXCEEDED))
    (try! (validate-batch-id batch-id))
    (try! (validate-serial-number serial-number))
    (try! (validate-manufacturer manufacturer))
    (try! (validate-expiration expiration-date))
    (try! (validate-quantity quantity))
    (try! (validate-status status))
    (try! (validate-metadata metadata))
    (try! (validate-temperature-range temperature-range))
    (try! (validate-shelf-life shelf-life))
    (asserts! (not (is-some (map-get? assets { id: next-id }))) (err ERR-ASSET-EXISTS))
    (let ((batch-entry (map-get? assets-by-batch batch-id)))
      (match batch-entry
        entry
          (if (<= (+ (get count entry) quantity) u1000)
              (begin
                (map-set assets-by-batch batch-id
                  { id: next-id, count: (+ (get count entry) quantity) }
                )
                (ok true)
              )
              (err ERR-BATCH-SIZE-EXCEEDED)
          )
        (begin
          (map-insert assets-by-batch batch-id
            { id: next-id, count: quantity }
          )
          (ok true)
        )
      )
    )
    (let ((auth-recipient (unwrap! auth (err ERR-UNAUTHORIZED))))
      (try! (stx-transfer? (var-get mint-fee) tx-sender auth-recipient))
    )
    (map-insert assets { id: next-id }
      {
        owner: tx-sender,
        batch-id: batch-id,
        serial-number: serial-number,
        manufacturer: manufacturer,
        expiration-date: expiration-date,
        quantity: quantity,
        status: status,
        metadata: metadata,
        temperature-range: temperature-range,
        shelf-life: shelf-life,
        timestamp: block-height,
        locked: false
      }
    )
    (var-set asset-counter (+ next-id u1))
    (print { event: "asset-registered", id: next-id })
    (ok next-id)
  )
)

(define-public (batch-register-assets
  (batch-details (list 10
    {
      batch-id: (string-ascii 64),
      serial-number: (string-ascii 32),
      manufacturer: (string-ascii 100),
      expiration-date: uint,
      quantity: uint,
      status: (string-ascii 32),
      metadata: (string-ascii 1024),
      temperature-range: (string-ascii 32),
      shelf-life: uint
    }
  ))
)
  (let (
        (len-batch (len batch-details))
        (start-id (var-get asset-counter))
      )
    (asserts! (<= len-batch u10) (err ERR-BATCH-SIZE-EXCEEDED))
    (fold
      register-batch-item
      batch-details
      (ok start-id)
    )
  )
)

(define-private (register-batch-item
  (detail {
    batch-id: (string-ascii 64),
    serial-number: (string-ascii 32),
    manufacturer: (string-ascii 100),
    expiration-date: uint,
    quantity: uint,
    status: (string-ascii 32),
    metadata: (string-ascii 1024),
    temperature-range: (string-ascii 32),
    shelf-life: uint
  })
  (result (response uint uint))
)
  (match result
    success
      (begin
        (try! (validate-batch-id (get batch-id detail)))
        (try! (validate-serial-number (get serial-number detail)))
        (try! (validate-manufacturer (get manufacturer detail)))
        (try! (validate-expiration (get expiration-date detail)))
        (try! (validate-quantity (get quantity detail)))
        (try! (validate-status (get status detail)))
        (try! (validate-metadata (get metadata detail)))
        (try! (validate-temperature-range (get temperature-range detail)))
        (try! (validate-shelf-life (get shelf-life detail)))
        (let (
              (next-id success)
              (auth (var-get authority-principal))
            )
          (asserts! (not (is-some (map-get? assets { id: next-id }))) (err ERR-ASSET-EXISTS))
          (let ((auth-recipient (unwrap! auth (err ERR-UNAUTHORIZED))))
            (try! (stx-transfer? (var-get mint-fee) tx-sender auth-recipient))
          )
          (map-insert assets { id: next-id }
            {
              owner: tx-sender,
              batch-id: (get batch-id detail),
              serial-number: (get serial-number detail),
              manufacturer: (get manufacturer detail),
              expiration-date: (get expiration-date detail),
              quantity: (get quantity detail),
              status: (get status detail),
              metadata: (get metadata detail),
              temperature-range: (get temperature-range detail),
              shelf-life: (get shelf-life detail),
              timestamp: block-height,
              locked: false
            }
          )
          (map-insert assets-by-batch (get batch-id detail)
            { id: next-id, count: (get quantity detail) }
          )
          (ok (+ next-id u1))
        )
      )
    err
      err
  )
)

(define-public (update-asset-status
  (id uint)
  (new-status (string-ascii 32))
)
  (let ((asset-opt (map-get? assets { id: id })))
    (match asset-opt
      asset
        (begin
          (asserts! (is-eq (get owner asset) tx-sender) (err ERR-UNAUTHORIZED))
          (asserts! (not (get locked asset)) (err ERR-ASSET-LOCKED))
          (try! (validate-status new-status))
          (map-set assets { id: id }
            {
              owner: (get owner asset),
              batch-id: (get batch-id asset),
              serial-number: (get serial-number asset),
              manufacturer: (get manufacturer asset),
              expiration-date: (get expiration-date asset),
              quantity: (get quantity asset),
              status: new-status,
              metadata: (get metadata asset),
              temperature-range: (get temperature-range asset),
              shelf-life: (get shelf-life asset),
              timestamp: block-height,
              locked: (get locked asset)
            }
          )
          (map-set asset-updates { id: id }
            {
              update-batch-id: (get batch-id asset),
              update-status: new-status,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (print { event: "asset-status-updated", id: id })
          (ok true)
        )
      (err ERR-ASSET-NOT-FOUND)
    )
  )
)

(define-public (lock-asset (id uint))
  (let ((asset-opt (map-get? assets { id: id })))
    (match asset-opt
      asset
        (begin
          (asserts! (is-eq (get owner asset) tx-sender) (err ERR-UNAUTHORIZED))
          (map-set assets { id: id }
            {
              owner: (get owner asset),
              batch-id: (get batch-id asset),
              serial-number: (get serial-number asset),
              manufacturer: (get manufacturer asset),
              expiration-date: (get expiration-date asset),
              quantity: (get quantity asset),
              status: (get status asset),
              metadata: (get metadata asset),
              temperature-range: (get temperature-range asset),
              shelf-life: (get shelf-life asset),
              timestamp: (get timestamp asset),
              locked: true
            }
          )
          (ok true)
        )
      (err ERR-ASSET-NOT-FOUND)
    )
  )
)

(define-read-only (get-asset-updates (id uint))
  (map-get? asset-updates { id: id })
)

(impl-trait 'SP2PABAF9FTAJYNFZH93XENAJ8FVY99RRM50D2JG9.nft-trait.nft-trait)

(define-public (transfer
  (asset-id uint)
  (sender principal)
  (recipient principal)
  (memo (optional (buff 34)))
)
  (begin
    (asserts! (is-eq tx-sender sender) (err ERR-UNAUTHORIZED))
    (let ((asset-opt (map-get? assets { id: asset-id })))
      (match asset-opt
        asset
          (begin
            (asserts! (not (get locked asset)) (err ERR-ASSET-LOCKED))
            (map-set assets { id: asset-id }
              {
                owner: recipient,
                batch-id: (get batch-id asset),
                serial-number: (get serial-number asset),
                manufacturer: (get manufacturer asset),
                expiration-date: (get expiration-date asset),
                quantity: (get quantity asset),
                status: (get status asset),
                metadata: (get metadata asset),
                temperature-range: (get temperature-range asset),
                shelf-life: (get shelf-life asset),
                timestamp: (get timestamp asset),
                locked: (get locked asset)
              }
            )
            (print { event: "nft-transfer", id: asset-id })
            (ok true)
          )
        (err ERR-ASSET-NOT-FOUND)
      )
    )
  )
)

(define-read-only (get-owner (asset-id uint))
  (match (map-get? assets { id: asset-id })
    asset (ok (get owner asset))
    (err ERR-ASSET-NOT-FOUND)
  )
)

(define-read-only (get-last-token-id)
  (ok (- (var-get asset-counter) u1))
)

(define-read-only (get-token-supply)
  (ok (var-get asset-counter))
)

(define-public (transfer? 
  (asset-id uint)
  (sender principal)
  (recipient principal)
  (memo (optional (buff 34)))
)
  (transfer asset-id sender recipient memo)
)

(define-read-only (get-token-uri? (asset-id uint))
  (ok none)
)