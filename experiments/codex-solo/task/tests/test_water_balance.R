source("R/water_balance.R")
same <- function(a, b) stopifnot(isTRUE(all.equal(a, b)))

# Irrigation enters the reservoir.
out <- water_balance(rain = 0, irrigation = 10, etc = 4, capacity = 100, initial = 20)
same(out$storage, 26)

# A dry spell empties the reservoir, never below zero, and the unmet demand is reported.
out <- water_balance(rain = c(0, 0), irrigation = c(0, 0), etc = c(8, 8), capacity = 50, initial = 10)
same(out$storage, c(2, 0))
same(out$deficit, c(0, 6))

# Water in excess drains.
out <- water_balance(rain = 60, irrigation = 0, etc = 0, capacity = 50, initial = 10)
same(out$drainage, 20)

# Mass is conserved over a long series.
set.seed(1)
rain <- runif(100, 0, 20); irrigation <- runif(100, 0, 5); etc <- runif(100, 0, 12)
out <- water_balance(rain, irrigation, etc, capacity = 80, initial = 40)
same(40 + sum(rain) + sum(irrigation) - sum(etc) - sum(out$drainage) + sum(out$deficit), out$storage[100])
stopifnot(all(out$storage >= 0), all(out$storage <= 80))
cat("all tests passed\n")
