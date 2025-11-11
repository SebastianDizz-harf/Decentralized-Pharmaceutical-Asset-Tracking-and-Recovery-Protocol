(define-constant ERR_INVALID_ORACLE (err u300))
(define-constant ERR_DATA_MISMATCH (err u301))
(define-constant ERR_INVALID_LOCATION (err u302))
(define-constant ERR_INVALID_CONFIDENCE (err u303))
(define-constant ERR_INVALID_ASSET_ID (err u304))
(define-constant ERR_ORACLE_ALREADY_EXISTS (err u305))
(define-constant ERR_ORACLE_NOT_FOUND (err u306))
(define-constant ERR_MAX_ORACLES_EXCEEDED (err u307))
(define-constant ERR_INVALID_THRESHOLD (err u308))
(define-constant ERR_NOT_ADMIN (err u309))
(define-constant ERR_FEED_ALREADY_EXISTS (err u310))
(define-constant ERR_INVALID_TIMESTAMP (err u311))

(define-data-var admin principal tx-sender)
(define-data-var max-oracles uint u10)
(define-data-var confidence-threshold uint u70)
(define-data-var next-feed-id uint u0)

(define-map authorized-oracles { oracle: principal } { added-at: uint, active: bool })
(define-map oracle-feeds { asset-id: uint } { 
  feed-id: uint, 
  location: (string-ascii 128), 
  confidence: uint, 
  timestamp: uint, 
  oracle: principal 
})
(define-map feed-history { feed-id: uint } { 
  asset-id: uint, 
  location: (string-ascii 128), 
  confidence: uint, 
  timestamp: uint, 
  oracle: principal 
})
(define-map oracle-submissions { oracle: principal } { total-submissions: uint, last-submission: uint })

(define-read-only (get-admin) (var-get admin))
(define-read-only (get-max-oracles) (var-get max-oracles))
(define-read-only (get-confidence-threshold) (var-get confidence-threshold))
(define-read-only (get-authorized-oracle (oracle principal)) 
  (map-get? authorized-oracles { oracle: oracle }))
(define-read-only (get-oracle-feed (asset-id uint)) 
  (map-get? oracle-feeds { asset-id: asset-id }))
(define-read-only (get-feed-history (feed-id uint)) 
  (map-get? feed-history { feed-id: feed-id }))
(define-read-only (get-oracle-stats (oracle principal)) 
  (map-get? oracle-submissions { oracle: oracle }))

(define-private (validate-location (loc (string-ascii 128))) 
  (if (and (> (len loc) u0) (<= (len loc) u128)) 
      (ok true) 
      (err ERR_INVALID_LOCATION)))
(define-private (validate-confidence (conf uint)) 
  (if (and (> conf u0) (<= conf u100)) 
      (ok true) 
      (err ERR_INVALID_CONFIDENCE)))
(define-private (validate-asset-id (id uint)) 
  (if (> id u0) 
      (ok true) 
      (err ERR_INVALID_ASSET_ID)))
(define-private (validate-timestamp (ts uint)) 
  (if (>= ts block-height) 
      (ok true) 
      (err ERR_INVALID_TIMESTAMP)))
(define-private (is-authorized-oracle (oracle principal)) 
  (match (get-authorized-oracle oracle) 
    oracle-data (and (get active oracle-data) true) 
    false))

(define-public (set-admin (new-admin principal)) 
  (begin 
    (asserts! (is-eq tx-sender (get-admin)) ERR_NOT_ADMIN) 
    (var-set admin new-admin) 
    (ok true)))
(define-public (set-max-oracles (new-max uint)) 
  (begin 
    (asserts! (is-eq tx-sender (get-admin)) ERR_NOT_ADMIN) 
    (asserts! (> new-max u0) ERR_INVALID_THRESHOLD) 
    (var-set max-oracles new-max) 
    (ok true)))
(define-public (set-confidence-threshold (new-threshold uint)) 
  (begin 
    (asserts! (is-eq tx-sender (get-admin)) ERR_NOT_ADMIN) 
    (asserts! (and (> new-threshold u0) (<= new-threshold u100)) ERR_INVALID_THRESHOLD) 
    (var-set confidence-threshold new-threshold) 
    (ok true)))
(define-public (add-authorized-oracle (oracle principal)) 
  (let ((current-oracle (get-authorized-oracle oracle)) 
        (current-count (fold get-oracle-count (list ) u0))) 
    (asserts! (is-eq tx-sender (get-admin)) ERR_NOT_ADMIN) 
    (asserts! (is-none current-oracle) ERR_ORACLE_ALREADY_EXISTS) 
    (asserts! (< current-count (get-max-oracles)) ERR_MAX_ORACLES_EXCEEDED) 
    (map-insert authorized-oracles { oracle: oracle } { 
      added-at: block-height, 
      active: true 
    }) 
    (map-insert oracle-submissions { oracle: oracle } { 
      total-submissions: u0, 
      last-submission: u0 
    }) 
    (ok true)))
(define-public (remove-authorized-oracle (oracle principal)) 
  (begin 
    (asserts! (is-eq tx-sender (get-admin)) ERR_NOT_ADMIN) 
    (match (get-authorized-oracle oracle) 
      oracle-data 
        (begin 
          (map-set authorized-oracles { oracle: oracle } { 
            added-at: (get added-at oracle-data), 
            active: false 
          }) 
          (ok true)) 
      (err ERR_ORACLE_NOT_FOUND))))
(define-public (toggle-oracle-status (oracle principal) (active bool)) 
  (begin 
    (asserts! (is-eq tx-sender (get-admin)) ERR_NOT_ADMIN) 
    (match (get-authorized-oracle oracle) 
      oracle-data 
        (begin 
          (map-set authorized-oracles { oracle: oracle } { 
            added-at: (get added-at oracle-data), 
            active: active 
          }) 
          (ok true)) 
      (err ERR_ORACLE_NOT_FOUND))))

(define-public (submit-recovery-data (asset-id uint) (location (string-ascii 128)) (confidence uint) (timestamp uint)) 
  (let ((oracle (tx-sender)) 
        (current-threshold (get-confidence-threshold))) 
    (try! (validate-asset-id asset-id)) 
    (try! (validate-location location)) 
    (try! (validate-confidence confidence)) 
    (try! (validate-timestamp timestamp)) 
    (asserts! (is-authorized-oracle oracle) ERR_INVALID_ORACLE) 
    (asserts! (>= confidence current-threshold) ERR_DATA_MISMATCH) 
    (match (get-oracle-feed asset-id) 
      existing-feed (err ERR_FEED_ALREADY_EXISTS) 
      (let ((next-id (var-get next-feed-id)) 
            (stats (unwrap! (get-oracle-stats oracle) (err u0)))) 
        (map-set oracle-feeds { asset-id: asset-id } { 
          feed-id: next-id, 
          location: location, 
          confidence: confidence, 
          timestamp: timestamp, 
          oracle: oracle 
        }) 
        (map-insert feed-history { feed-id: next-id } { 
          asset-id: asset-id, 
          location: location, 
          confidence: confidence, 
          timestamp: timestamp, 
          oracle: oracle 
        }) 
        (map-set oracle-submissions { oracle: oracle } { 
          total-submissions: (+ (get total-submissions stats) u1), 
          last-submission: timestamp 
        }) 
        (var-set next-feed-id (+ next-id u1)) 
        (print { 
          event: "recovery-data-submitted", 
          asset-id: asset-id, 
          confidence: confidence, 
          oracle: oracle 
        }) 
        (ok next-id)))))

(define-public (update-feed-confidence (asset-id uint) (new-confidence uint)) 
  (let ((feed (unwrap! (get-oracle-feed asset-id) (err ERR_INVALID_ASSET_ID))) 
        (oracle (tx-sender))) 
    (asserts! (is-authorized-oracle oracle) ERR_INVALID_ORACLE) 
    (asserts! (is-eq oracle (get oracle feed)) ERR_NOT_ADMIN) 
    (try! (validate-confidence new-confidence)) 
    (map-set oracle-feeds { asset-id: asset-id } { 
      feed-id: (get feed-id feed), 
      location: (get location feed), 
      confidence: new-confidence, 
      timestamp: block-height, 
      oracle: oracle 
    }) 
    (ok true)))

(define-read-only (get-oracle-count) 
  (fold 
    (lambda (oracle count) 
      (if (is-some (get-authorized-oracle oracle)) 
          (+ count u1) 
          count)) 
    (list ) u0))

(define-public (get-total-feeds) 
  (ok (var-get next-feed-id)))