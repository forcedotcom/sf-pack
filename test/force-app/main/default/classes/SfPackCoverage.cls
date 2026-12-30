// Plain (non-test) class so the e2e coverage tests have real ApexCodeCoverageAggregate rows
public with sharing class SfPackCoverage {
	public static String greet(String name) {
		return String.isBlank(name) ? 'Hello' : 'Hello ' + name;
	}
}
