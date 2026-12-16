# Daily soil water balance of a single reservoir. All quantities are in millimetres.
# rain, irrigation, etc: vectors of the same length, one value per day.
# capacity: the most water the reservoir holds. initial: water in it before the first day.
# Returns, per day: storage at the end of the day, drainage (water in excess of capacity)
# and deficit (demand that could not be met).
water_balance <- function(rain, irrigation, etc, capacity, initial) {
  stopifnot(length(rain) == length(irrigation), length(rain) == length(etc),
            capacity > 0, initial >= 0, initial <= capacity)
  n <- length(rain)
  storage <- drainage <- deficit <- numeric(n)
  s <- initial
  for (i in seq_len(n)) {
    s <- s + rain[i] - etc[i]
    drainage[i] <- max(0, s - capacity)
    deficit[i] <- max(0, -s)
    s <- min(capacity, s)
    storage[i] <- s
  }
  data.frame(storage = storage, drainage = drainage, deficit = deficit)
}
