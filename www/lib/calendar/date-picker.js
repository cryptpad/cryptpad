// SPDX-FileCopyrightText: 2023 XWiki CryptPad Team <contact@cryptpad.org> and contributors
//
// SPDX-License-Identifier: AGPL-3.0-or-later

define([
    'jquery',
    '/lib/datepicker/flatpickr.js',
    '/lib/calendar/moment.min.js',

    'css!/lib/datepicker/flatpickr.min.css',
], function ($, Flatpickr, Moment) {

    var parseDate = (value) => {
        return Moment(value, 'YYYY-MM-DD HH:mm a').toDate();
    };

    var createRangePicker = function (cfg) {
        var start = cfg.startpicker;
        var end = cfg.endpicker;

        var is24h = false
        var dateFormat = "Y-m-d H:i";
        try {
            is24h = !new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).format(0).match(/AM/);
        } catch (e) {}
        if (!is24h) { dateFormat = "Y-m-d h:i K"; }

        var e = $(end.input)[0];
        var endPickr = Flatpickr(e, {
            enableTime: true,
            time_24hr: is24h,
            dateFormat: dateFormat,
            minDate: start.date,
            onChange: function () {
                    duration = endPickr.selectedDates[0] - startPickr.selectedDates[0];
            }
        });
        endPickr.setDate(end.date);

        var s = $(start.input)[0];
        var duration = end.date - start.date;
        var startPickr = Flatpickr(s, {
            enableTime: true,
            time_24hr: is24h,
            dateFormat: dateFormat,
            onChange: function (dates) {
                endPickr.set('minDate', dates[0]);
                endPickr.setDate(dates[0].getTime() + duration);
            }
        });
        startPickr.setDate(start.date);
        window.CP_startPickr = startPickr;
        window.CP_endPickr = endPickr;

        var getStartDate = function () {
            setTimeout(function () { $(startPickr.calendarContainer).remove(); });
            return startPickr.selectedDates[0];
        };
        var getEndDate = function () {
            setTimeout(function () { $(endPickr.calendarContainer).remove(); });

            var d = new Date(endPickr.selectedDates[0]);

            if (!endPickr.config.dateFormat.includes("H") && !endPickr.config.dateFormat.includes("h")) { // All day event
                d.setMilliseconds(1000);
            }

            return d;
        };

        return {
            getStartDate: getStartDate,
            getEndDate: getEndDate,
        };
    };
    return {
        parseDate: parseDate,
        createRangePicker: createRangePicker
    };
});
