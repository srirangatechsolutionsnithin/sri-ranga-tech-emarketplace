UPDATE report_schedules SET name = 'Sri Ranga eMarket ' || substr(name, length('Sri Ranga Tech eMarket ') + 1) WHERE name LIKE 'Sri Ranga Tech eMarket %';
