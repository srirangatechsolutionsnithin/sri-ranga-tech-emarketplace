-- Standard report names now start "Sri Ranga Tech eMarket". Rename any names already saved on automatic report emails so they still match the list.
UPDATE report_schedules SET name = 'Sri Ranga Tech eMarket ' || substr(name, length('Sri Ranga eMarket ') + 1) WHERE name LIKE 'Sri Ranga eMarket %';
