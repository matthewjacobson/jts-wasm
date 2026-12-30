package org.locationtech.jts.geom;

// Test-only access to JTS's own package-private switch. GeometryOverlayTest
// mutates it, so a startup property alone cannot isolate the JUnit methods.
public final class OverlayTrial implements Runnable {
  public static void select(boolean ng) {
    GeometryOverlay.setOverlayImpl(ng ? "ng" : "old");
  }

  @Override public void run() {
    select("ng".equals(System.getProperty("jts.overlay")));
  }
}
