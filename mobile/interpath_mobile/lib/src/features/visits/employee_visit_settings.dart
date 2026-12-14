import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/secure_session_store.dart';

const employeeBranches = <String>[
  'HARARE',
  'BULAWAYO',
  'MUTARE',
  'CHITUNGWIZA',
  'GWERU',
  'BINDURA',
  'MASVINGO',
  'KWEKWE',
  'ALL',
];

class EmployeeVisitSettings {
  const EmployeeVisitSettings({
    required this.branch,
    required this.dateFrom,
    required this.dateTo,
  });

  final String branch;
  final DateTime dateFrom;
  final DateTime dateTo;
  DateTime get date => dateTo;

  EmployeeVisitSettings copyWith({
    String? branch,
    DateTime? dateFrom,
    DateTime? dateTo,
  }) {
    return EmployeeVisitSettings(
      branch: branch ?? this.branch,
      dateFrom: dateFrom ?? this.dateFrom,
      dateTo: dateTo ?? this.dateTo,
    );
  }
}

final employeeVisitSettingsProvider = AsyncNotifierProvider<
    EmployeeVisitSettingsController, EmployeeVisitSettings>(
  EmployeeVisitSettingsController.new,
);

class EmployeeVisitSettingsController
    extends AsyncNotifier<EmployeeVisitSettings> {
  @override
  Future<EmployeeVisitSettings> build() async {
    final branch =
        await ref.read(secureSessionStoreProvider).readEmployeeBranch();
    return EmployeeVisitSettings(
      branch: branch?.trim().toUpperCase() ?? '',
      dateFrom: DateTime.now(),
      dateTo: DateTime.now(),
    );
  }

  Future<void> selectBranch(String branch) async {
    final value = branch.trim().toUpperCase();
    if (value.isEmpty) return;
    final current = state.value ??
        EmployeeVisitSettings(
          branch: '',
          dateFrom: DateTime.now(),
          dateTo: DateTime.now(),
        );
    state = AsyncData(current.copyWith(branch: value));
    await ref.read(secureSessionStoreProvider).saveEmployeeBranch(value);
  }

  void selectDateRange(DateTime dateFrom, DateTime dateTo) {
    final current = state.value ??
        EmployeeVisitSettings(
          branch: '',
          dateFrom: DateTime.now(),
          dateTo: DateTime.now(),
        );
    state = AsyncData(current.copyWith(dateFrom: dateFrom, dateTo: dateTo));
  }
}
