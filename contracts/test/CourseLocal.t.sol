// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.23;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AgenticJobEscrow} from "../src/AgenticJobEscrow.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

/// @dev Course-local regression against the unchanged Souq escrow.
/// These are EVM tests; deployment receipts and CLI checks are separate evidence.
contract CourseLocalTest is Test {
    MockERC20 internal bounty;
    AgenticJobEscrow internal escrow;

    address internal client = makeAddr("client");
    address internal provider = makeAddr("provider");
    address internal evaluator = makeAddr("evaluator");
    address internal treasury = makeAddr("treasury");
    address internal formerOwner = makeAddr("former-owner");
    address internal outsider = makeAddr("outsider");
    address internal client2 = makeAddr("client-2");
    address internal provider2 = makeAddr("provider-2");
    address internal evaluator2 = makeAddr("evaluator-2");

    uint256 internal constant BUDGET = 100e6;
    uint256 internal constant INITIAL_BALANCE = 1_000_000e6;
    uint256 internal constant FEE_BP = 500;
    bytes32 internal constant DESCRIPTION = keccak256("course task manifest CID");
    bytes32 internal constant DELIVERY = keccak256("course delivery manifest CID");
    bytes32 internal constant REPORT = keccak256("course verification report CID");

    function setUp() public {
        bounty = new MockERC20("Mock BOUNTY (valueless test token)", "BOUNTY", 6);
        escrow = new AgenticJobEscrow(address(bounty), treasury, FEE_BP, FEE_BP, formerOwner);
        // Freeze before creating the first business job, as required by SPEC §8.2.
        vm.prank(formerOwner);
        escrow.renounceOwnership();
        bounty.mint(client, INITIAL_BALANCE);
        bounty.mint(client2, INITIAL_BALANCE);
    }

    function test_frozenConfigurationMatchesCourseDemo() public view {
        assertEq(bounty.symbol(), "BOUNTY");
        assertEq(bounty.decimals(), 6);
        assertEq(escrow.owner(), address(0));
        assertEq(address(escrow.token()), address(bounty));
        assertEq(escrow.treasury(), treasury);
        assertEq(escrow.platformFeeBP(), FEE_BP);
        assertEq(escrow.evaluatorFeeBP(), FEE_BP);
        assertEq(escrow.jobCount(), 0);
    }

    function test_freezeBlocksFeeTreasuryAndOwnershipChanges() public {
        address[6] memory callers = [formerOwner, client, provider, evaluator, treasury, outsider];
        for (uint256 i; i < callers.length; ++i) {
            bytes memory unauthorized = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, callers[i]);
            vm.prank(callers[i]);
            vm.expectRevert(unauthorized);
            escrow.setPlatformFee(1_000);
            vm.prank(callers[i]);
            vm.expectRevert(unauthorized);
            escrow.setEvaluatorFee(1_000);
            vm.prank(callers[i]);
            vm.expectRevert(unauthorized);
            escrow.setTreasury(outsider);
            vm.prank(callers[i]);
            vm.expectRevert(unauthorized);
            escrow.transferOwnership(callers[i]);
        }
        assertEq(escrow.owner(), address(0));
        assertEq(escrow.treasury(), treasury);
        assertEq(escrow.platformFeeBP(), FEE_BP);
        assertEq(escrow.evaluatorFeeBP(), FEE_BP);
    }

    function test_successShowsOpenFundedSubmittedCompletedAndThreeWaySplit() public {
        uint256 id = _create(client, provider, evaluator);
        _assertStatus(id, AgenticJobEscrow.JobStatus.Open);
        _fund(id, client, BUDGET);
        _assertStatus(id, AgenticJobEscrow.JobStatus.Funded);
        assertEq(bounty.balanceOf(address(escrow)), BUDGET);
        _submit(id, provider);
        _assertStatus(id, AgenticJobEscrow.JobStatus.Submitted);
        vm.prank(evaluator);
        escrow.complete(id, REPORT, "");
        _assertStatus(id, AgenticJobEscrow.JobStatus.Completed);
        assertEq(bounty.balanceOf(provider), 90e6);
        assertEq(bounty.balanceOf(evaluator), 5e6);
        assertEq(bounty.balanceOf(treasury), 5e6);
        assertEq(bounty.balanceOf(client), INITIAL_BALANCE - BUDGET);
        assertEq(bounty.balanceOf(address(escrow)), 0);
        assertEq(escrow.getJob(id).deliverable, DELIVERY);
        _assertTerminalCallsDoNotMoveFunds(id);
    }

    function test_approveDoesNotFundAndMissingProviderCannotTakeBudget() public {
        uint256 id = _create(client, address(0), evaluator);
        vm.prank(client);
        escrow.setBudget(id, BUDGET, "");
        vm.prank(client);
        bounty.approve(address(escrow), BUDGET);
        _assertStatus(id, AgenticJobEscrow.JobStatus.Open);
        assertEq(bounty.allowance(client, address(escrow)), BUDGET);
        bytes32 balances = _balancesHash();
        vm.prank(client);
        vm.expectRevert(AgenticJobEscrow.ProviderNotSet.selector);
        escrow.fund(id, BUDGET, "");
        assertEq(_balancesHash(), balances);
    }

    function test_changedBudgetRejectsStaleFundingWithoutMovingTokens() public {
        uint256 id = _create(client, provider, evaluator);
        vm.prank(client);
        escrow.setBudget(id, BUDGET, "");
        vm.prank(client);
        bounty.approve(address(escrow), BUDGET * 2);
        vm.prank(provider);
        escrow.setBudget(id, BUDGET * 2, "");
        bytes32 balances = _balancesHash();
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(AgenticJobEscrow.BudgetMismatch.selector, BUDGET, BUDGET * 2));
        escrow.fund(id, BUDGET, "");
        _assertStatus(id, AgenticJobEscrow.JobStatus.Open);
        assertEq(_balancesHash(), balances);
        assertEq(bounty.allowance(client, address(escrow)), BUDGET * 2);
        vm.prank(client);
        escrow.fund(id, BUDGET * 2, "");
        assertEq(bounty.balanceOf(address(escrow)), BUDGET * 2);
    }

    function test_nonProviderCannotSubmitAndNonEvaluatorCannotPay() public {
        uint256 id = _funded();
        bytes32 balances = _balancesHash();
        address[3] memory submitters = [client, evaluator, outsider];
        for (uint256 i; i < submitters.length; ++i) {
            vm.prank(submitters[i]);
            vm.expectRevert(AgenticJobEscrow.NotProvider.selector);
            escrow.submit(id, DELIVERY, "");
        }
        _assertStatus(id, AgenticJobEscrow.JobStatus.Funded);
        assertEq(escrow.getJob(id).deliverable, bytes32(0));
        _submit(id, provider);
        address[3] memory completers = [client, provider, outsider];
        for (uint256 i; i < completers.length; ++i) {
            vm.prank(completers[i]);
            vm.expectRevert(AgenticJobEscrow.NotEvaluator.selector);
            escrow.complete(id, REPORT, "");
        }
        _assertStatus(id, AgenticJobEscrow.JobStatus.Submitted);
        assertEq(_balancesHash(), balances);
    }

    function test_clientCannotUnilaterallyRejectAfterFundingOrSubmission() public {
        uint256 id = _funded();
        bytes32 balances = _balancesHash();
        vm.prank(client);
        vm.expectRevert(AgenticJobEscrow.NotEvaluator.selector);
        escrow.reject(id, REPORT, "");
        _assertStatus(id, AgenticJobEscrow.JobStatus.Funded);
        _submit(id, provider);
        vm.prank(client);
        vm.expectRevert(AgenticJobEscrow.NotEvaluator.selector);
        escrow.reject(id, REPORT, "");
        _assertStatus(id, AgenticJobEscrow.JobStatus.Submitted);
        assertEq(_balancesHash(), balances);
    }

    function test_onlyClientCanRejectOpenAndThereIsNoTokenRefund() public {
        uint256 id = _create(client, provider, evaluator);
        vm.prank(client);
        escrow.setBudget(id, BUDGET, "");
        bytes32 balances = _balancesHash();
        vm.prank(evaluator);
        vm.expectRevert(AgenticJobEscrow.NotClient.selector);
        escrow.reject(id, REPORT, "");
        vm.prank(client);
        escrow.reject(id, REPORT, "");
        _assertStatus(id, AgenticJobEscrow.JobStatus.Rejected);
        assertEq(_balancesHash(), balances);
        _assertTerminalCallsDoNotMoveFunds(id);
    }

    function test_evaluatorCanRejectFundedAndReturnFullBudget() public {
        uint256 id = _funded();
        vm.prank(evaluator);
        escrow.reject(id, REPORT, "");
        _assertFullRefund(id, AgenticJobEscrow.JobStatus.Rejected);
        _assertTerminalCallsDoNotMoveFunds(id);
    }

    function test_evaluatorCanRejectSubmittedAndReturnFullBudget() public {
        uint256 id = _funded();
        _submit(id, provider);
        vm.prank(evaluator);
        escrow.reject(id, REPORT, "");
        _assertFullRefund(id, AgenticJobEscrow.JobStatus.Rejected);
        _assertTerminalCallsDoNotMoveFunds(id);
    }

    function test_oneSecondBeforeDeadlineRefundBlockedAndCompleteAllowed() public {
        uint256 id = _funded();
        _submit(id, provider);
        vm.warp(escrow.getJob(id).expiredAt - 1);
        bytes32 balances = _balancesHash();
        vm.prank(outsider);
        vm.expectRevert(AgenticJobEscrow.NotExpired.selector);
        escrow.claimRefund(id);
        assertEq(_balancesHash(), balances);
        vm.prank(evaluator);
        escrow.complete(id, REPORT, "");
        _assertStatus(id, AgenticJobEscrow.JobStatus.Completed);
    }

    function test_exactDeadlineFundedRejectBlockedAndAnyoneRefundsClient() public {
        uint256 id = _funded();
        vm.warp(escrow.getJob(id).expiredAt);
        bytes32 balances = _balancesHash();
        vm.prank(evaluator);
        vm.expectRevert(AgenticJobEscrow.JobExpired.selector);
        escrow.reject(id, REPORT, "");
        assertEq(_balancesHash(), balances);
        vm.prank(outsider);
        escrow.claimRefund(id);
        _assertFullRefund(id, AgenticJobEscrow.JobStatus.Expired);
        _assertTerminalCallsDoNotMoveFunds(id);
    }

    function test_exactDeadlineSubmittedCannotCompleteOrRejectButCanRefund() public {
        uint256 id = _funded();
        _submit(id, provider);
        vm.warp(escrow.getJob(id).expiredAt);
        bytes32 balances = _balancesHash();
        vm.prank(evaluator);
        vm.expectRevert(AgenticJobEscrow.JobExpired.selector);
        escrow.complete(id, REPORT, "");
        vm.prank(evaluator);
        vm.expectRevert(AgenticJobEscrow.JobExpired.selector);
        escrow.reject(id, REPORT, "");
        assertEq(_balancesHash(), balances);
        vm.prank(provider2);
        escrow.claimRefund(id);
        _assertFullRefund(id, AgenticJobEscrow.JobStatus.Expired);
    }

    function test_upstreamAllowsFundingAtDeadlineThenRefund() public {
        uint256 id = _create(client, provider, evaluator);
        vm.warp(escrow.getJob(id).expiredAt);
        // Intentional raw-contract experiment: application policy must block this.
        _fund(id, client, BUDGET);
        _assertStatus(id, AgenticJobEscrow.JobStatus.Funded);
        assertEq(bounty.balanceOf(address(escrow)), BUDGET);
        vm.prank(outsider);
        escrow.claimRefund(id);
        _assertFullRefund(id, AgenticJobEscrow.JobStatus.Expired);
    }

    function test_upstreamAllowsSubmissionAfterDeadlineThenRefund() public {
        uint256 id = _funded();
        vm.warp(escrow.getJob(id).expiredAt + 1);
        // Intentional raw-contract experiment: application policy must block this.
        _submit(id, provider);
        _assertStatus(id, AgenticJobEscrow.JobStatus.Submitted);
        assertEq(escrow.getJob(id).deliverable, DELIVERY);
        vm.prank(outsider);
        escrow.claimRefund(id);
        _assertFullRefund(id, AgenticJobEscrow.JobStatus.Expired);
    }

    function test_smallAmountsRoundBothFeesDownAndGiveRemainderToProvider() public {
        uint256[5] memory budgets = [uint256(1), 19, 20, 21, 101];
        uint256 providerTotal;
        uint256 feeTotal;
        for (uint256 i; i < budgets.length; ++i) {
            uint256 id = _create(client, provider, evaluator);
            _fund(id, client, budgets[i]);
            _submit(id, provider);
            vm.prank(evaluator);
            escrow.complete(id, REPORT, "");
            uint256 fee = budgets[i] / 20;
            feeTotal += fee;
            providerTotal += budgets[i] - fee * 2;
        }
        assertEq(bounty.balanceOf(provider), providerTotal);
        assertEq(bounty.balanceOf(evaluator), feeTotal);
        assertEq(bounty.balanceOf(treasury), feeTotal);
        assertEq(bounty.balanceOf(address(escrow)), 0);
    }

    function test_multipleRolesJobsAndDirectDonationPreserveActiveLiability() public {
        uint256 paid = _create(client, provider, evaluator);
        uint256 refunded = _create(client2, provider2, evaluator2);
        uint256 active = _create(client, provider2, evaluator2);
        _fund(paid, client, BUDGET);
        _fund(refunded, client2, BUDGET + 1);
        _fund(active, client, BUDGET * 2);
        _submit(paid, provider);
        _submit(refunded, provider2);
        bounty.mint(outsider, 7);
        vm.prank(outsider);
        bounty.transfer(address(escrow), 7);
        _assertLiabilityCovered();
        vm.prank(evaluator2);
        vm.expectRevert(AgenticJobEscrow.NotEvaluator.selector);
        escrow.complete(paid, REPORT, "");
        vm.prank(evaluator);
        escrow.complete(paid, REPORT, "");
        _assertLiabilityCovered();
        vm.prank(evaluator2);
        escrow.reject(refunded, REPORT, "");
        assertEq(bounty.balanceOf(client2), INITIAL_BALANCE);
        _assertStatus(active, AgenticJobEscrow.JobStatus.Funded);
        assertEq(bounty.balanceOf(address(escrow)), BUDGET * 2 + 7);
        _assertLiabilityCovered();
        vm.warp(escrow.getJob(active).expiredAt);
        vm.prank(outsider);
        escrow.claimRefund(active);
        assertEq(bounty.balanceOf(address(escrow)), 7);
        assertEq(bounty.balanceOf(client), INITIAL_BALANCE - BUDGET);
        assertEq(bounty.balanceOf(provider2), 0);
        assertEq(bounty.balanceOf(evaluator2), 0);
        _assertLiabilityCovered();
    }

    function testFuzz_successConservesActualTokenBalancesAndRounding(uint96 rawBudget) public {
        uint256 budget = bound(uint256(rawBudget), 1, INITIAL_BALANCE);
        uint256 id = _create(client, provider, evaluator);
        _fund(id, client, budget);
        _submit(id, provider);
        vm.prank(evaluator);
        escrow.complete(id, REPORT, "");
        uint256 fee = budget * FEE_BP / 10_000;
        assertEq(bounty.balanceOf(provider), budget - fee * 2);
        assertEq(bounty.balanceOf(evaluator), fee);
        assertEq(bounty.balanceOf(treasury), fee);
        assertEq(bounty.balanceOf(address(escrow)), 0);
        assertEq(bounty.balanceOf(provider) + bounty.balanceOf(evaluator) + bounty.balanceOf(treasury), budget);
        assertEq(bounty.balanceOf(client), INITIAL_BALANCE - budget);
    }

    function test_unknownJobReadReturnsDefaultOpenWhileWritesReject() public {
        _create(client, provider, evaluator);
        uint256[2] memory ids = [uint256(0), escrow.jobCount() + 1];
        for (uint256 i; i < ids.length; ++i) {
            AgenticJobEscrow.Job memory missing = escrow.getJob(ids[i]);
            assertEq(missing.client, address(0));
            assertEq(missing.budget, 0);
            assertEq(uint256(missing.status), uint256(AgenticJobEscrow.JobStatus.Open));
            vm.prank(client);
            vm.expectRevert(AgenticJobEscrow.JobNotFound.selector);
            escrow.fund(ids[i], BUDGET, "");
        }
        // The CLI must validate the ID range; this upstream getter cannot do it.
    }

    function _create(address jobClient, address jobProvider, address jobEvaluator) internal returns (uint256) {
        vm.prank(jobClient);
        return escrow.createJob(jobProvider, jobEvaluator, block.timestamp + 1 days, DESCRIPTION, address(0), "");
    }

    function _fund(uint256 id, address jobClient, uint256 budget) internal {
        vm.prank(jobClient);
        escrow.setBudget(id, budget, "");
        vm.prank(jobClient);
        bounty.approve(address(escrow), budget);
        vm.prank(jobClient);
        escrow.fund(id, budget, "");
    }

    function _funded() internal returns (uint256 id) {
        id = _create(client, provider, evaluator);
        _fund(id, client, BUDGET);
    }

    function _submit(uint256 id, address jobProvider) internal {
        vm.prank(jobProvider);
        escrow.submit(id, DELIVERY, "");
    }

    function _assertStatus(uint256 id, AgenticJobEscrow.JobStatus expected) internal view {
        assertEq(uint256(escrow.getJob(id).status), uint256(expected));
    }

    function _assertFullRefund(uint256 id, AgenticJobEscrow.JobStatus status) internal view {
        _assertStatus(id, status);
        assertEq(bounty.balanceOf(client), INITIAL_BALANCE);
        assertEq(bounty.balanceOf(provider), 0);
        assertEq(bounty.balanceOf(evaluator), 0);
        assertEq(bounty.balanceOf(treasury), 0);
        assertEq(bounty.balanceOf(outsider), 0);
        assertEq(bounty.balanceOf(provider2), 0);
        assertEq(bounty.balanceOf(address(escrow)), 0);
    }

    function _assertTerminalCallsDoNotMoveFunds(uint256 id) internal {
        bytes32 balances = _balancesHash();
        AgenticJobEscrow.JobStatus status = escrow.getJob(id).status;
        vm.prank(provider);
        vm.expectRevert(AgenticJobEscrow.InvalidStatus.selector);
        escrow.submit(id, DELIVERY, "");
        vm.prank(evaluator);
        vm.expectRevert(AgenticJobEscrow.InvalidStatus.selector);
        escrow.complete(id, REPORT, "");
        vm.prank(evaluator);
        vm.expectRevert(AgenticJobEscrow.InvalidStatus.selector);
        escrow.reject(id, REPORT, "");
        vm.prank(outsider);
        vm.expectRevert(AgenticJobEscrow.InvalidStatus.selector);
        escrow.claimRefund(id);
        vm.prank(client);
        vm.expectRevert(AgenticJobEscrow.InvalidStatus.selector);
        escrow.fund(id, BUDGET, "");
        assertEq(_balancesHash(), balances);
        _assertStatus(id, status);
    }

    function _balancesHash() internal view returns (bytes32) {
        address[10] memory accounts = [
            client,
            provider,
            evaluator,
            treasury,
            formerOwner,
            outsider,
            client2,
            provider2,
            evaluator2,
            address(escrow)
        ];
        uint256[10] memory balances;
        for (uint256 i; i < accounts.length; ++i) {
            balances[i] = bounty.balanceOf(accounts[i]);
        }
        return keccak256(abi.encode(balances));
    }

    function _assertLiabilityCovered() internal view {
        uint256 liability;
        for (uint256 id = 1; id <= escrow.jobCount(); ++id) {
            AgenticJobEscrow.Job memory job = escrow.getJob(id);
            if (job.status == AgenticJobEscrow.JobStatus.Funded || job.status == AgenticJobEscrow.JobStatus.Submitted) {
                liability += job.budget;
            }
        }
        assertGe(bounty.balanceOf(address(escrow)), liability);
    }
}
