# Diagram readability and label placement

The logical, physical and measured floor diagrams use the same labelled artwork in the on-screen editor and PDF, editable Word and HTML reports. The planner does not move equipment or change a connection, wall, room, RF result or measured route merely to place a label.

- The floor view reserves device markers, user-authored annotation text, envelope and outline measurements and the report scale key. It tries several placements for a room name and dimensions. In a tight room it can retain just the name.
- Device labels try nearby positions first, then diagonals and slightly more distant positions. A thin dashed association leader distinguishes a displaced label from an actual network connection. A selected device gets first attempt at a free location; deselecting restores the ordinary deterministic layout.
- All three diagram views look for available positions along existing connection routes, avoiding equipment, allocated captions and, in the measured floor view, reserved annotation footprints. Long labels can be shortened with an ellipsis. If there is no safe position, the display caption is omitted rather than overlaying another label or marker. The route itself is preserved, including the existing treatment of unresolved measured routes.
- The **Diagram schedules** contain complete equipment names, coordinates, connection labels, connection endpoints and drawing annotations, regardless of whether a drawing has enough space for every caption. Use the editor object properties to edit a full name. The document notes explain this behaviour.
- Editor and exported artwork share the layout algorithm; selection highlighting, pan/zoom, dot grid and temporary editing aids remain editor-only. Word/HTML allow the report text to be edited; the embedded diagrams are artwork. Use the saved editable planner project to edit geometry and regenerate the report.

This is a presentation refinement, not a surveyed CAD drawing or a certified network, RF, installation or cable-routing model. Very dense layouts, overlapping user-authored annotations, and symbols placed on top of one another still require human review.
