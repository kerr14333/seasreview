series{
  title = "AirPassengers via spc"
  file = "air_spc.dat"
  format = "datevalue"
  period = 12
}
transform{ function = log }
regression{ variables = (td easter[8]) }
arima{ model = (0 1 1)(0 1 1) }
x11{ }
