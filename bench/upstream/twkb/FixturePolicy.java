import org.teavm.extension.spi.substitution.*;

public final class FixturePolicy extends SimpleSubstitutionPolicy {
    @Override public void contribute(SubstitutionSink sink) {
        sink.selectClasses(inPackage("javax.xml", true))
            .packagePrefix("org.teavm.classlib").simpleNamePrefix("T");
        // The CLI class loader otherwise picks the host JDK's serialization-dependent implementation.
        sink.selectClasses(named("org.xml.sax.SAXException"))
            .packagePrefix("org.teavm.classlib").simpleNamePrefix("T");
    }
}
