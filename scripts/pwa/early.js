// The build adds this line to the head of every page, after the styles. A script there waits for them, and the body waits
// for the script. Without it Chrome often reaches the body first, does not know yet that the page takes part in the
// transition from the page before (@view-transition in src/look.css), and drops it: about every second time.
