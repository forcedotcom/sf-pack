@IsTest
public with sharing class SfPackCoverageTest {
	@IsTest
	static void canGreet() {
		System.assertEquals('Hello Bob', SfPackCoverage.greet('Bob'));
		System.assertEquals('Hello', SfPackCoverage.greet(null));
	}
}
