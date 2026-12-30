# Overrides and Import Map

## Safe overrides

Consumers may extend supported Payload field options, labels, descriptions, access, admin presentation, custom metadata, and hook arrays where the factory merges them.

They may not replace:

- protected semantic names/types;
- slug-lock localization agreement;
- required Admin component paths/client props;
- package `custom.nexload` semantic metadata;
- server-side integer/date persistence contracts.

Read the exact factory spread order before claiming an override wins. Package-owned properties written after spreads remain authoritative.

## Import Map

Factories place package subpath strings such as:

```text
@nexload-sdk/payload-fields/admin/slug-field#SlugFieldComponent
@nexload-sdk/payload-fields/admin/jalali-date-field#JalaliDateFieldComponent
@nexload-sdk/payload-fields/admin/jalali-date-cell#JalaliDateCell
@nexload-sdk/payload-fields/admin/jalali-date-filter#JalaliDateFilter
@nexload-sdk/payload-fields/admin/money-field#MoneyFieldComponent
@nexload-sdk/payload-fields/admin/money-filter#MoneyFilter
```

These subpaths must exist in `package.json` exports and bundler entrypoints. After changing a component path/export, regenerate the consuming Payload Import Map and compile the Admin app.

## Style

`admin.className`, `admin.style`, `admin.width` and `admin.placeholder` work as in Payload's own fields. Every part has a class; the README lists them under "Admin CSS". The calendar style lies in `@layer payload-default`, so a rule of the host without a layer, or in a later layer, wins. Use logical properties: the components follow the direction of the panel.

## Server/client boundary

Root factories and formatting/parsing/plugin helpers are used from server configuration. React components include `"use client"` and belong behind Admin subpaths. Do not import Admin modules from server-only collection logic or export CSS/React transitively from the root.

Only serializable client props may cross into component descriptors. Slug sends a generator key, never the callback implementation or secrets.

## Plugin decision

Register `payloadFieldsPlugin` when:
1. A slug field references a named server generator.
2. Money values can be sent through REST or Local API as strings (e.g. Persian digits or thousands-separated strings). The plugin's `beforeOperation` hook reads them before Payload's core `parseFloat()` runs, and refuses text that is not exactly one amount. Plain numeric values work without the plugin.
3. Existing dates, timestamps or dates of other plugins should be Jalali: `jalaliDates: true`.
