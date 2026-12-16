package jvmsemantics;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.teavm.backend.javascript.TeaVMJavaScriptHost;
import org.teavm.model.BasicBlock;
import org.teavm.model.ClassHolder;
import org.teavm.model.ClassHolderTransformer;
import org.teavm.model.ClassHolderTransformerContext;
import org.teavm.model.Instruction;
import org.teavm.model.MethodHolder;
import org.teavm.model.MethodReference;
import org.teavm.model.Program;
import org.teavm.model.ValueType;
import org.teavm.model.Variable;
import org.teavm.model.instructions.AssignInstruction;
import org.teavm.model.instructions.BinaryInstruction;
import org.teavm.model.instructions.BinaryOperation;
import org.teavm.model.instructions.CastNumberInstruction;
import org.teavm.model.instructions.IntegerConstantInstruction;
import org.teavm.model.instructions.InvocationType;
import org.teavm.model.instructions.InvokeInstruction;
import org.teavm.model.instructions.NumericOperandType;
import org.teavm.vm.spi.TeaVMHost;
import org.teavm.vm.spi.TeaVMPlugin;

/**
 * Makes four pieces of TeaVM's runtime behave as desktop OpenRocket's JVM does. TeaVM loads it from
 * {@code META-INF/services/org.teavm.vm.spi.TeaVMPlugin} on the build's classpath; on the JVM
 * nothing loads it. It rewrites the compiler's model of each class, never the generated output.
 *
 * <ul>
 *   <li><b>Assertions off.</b> TeaVM's {@code Class.desiredAssertionStatus()} returns true, so every
 *       {@code assert} in the kernel runs in the browser. Desktop OpenRocket runs without
 *       {@code -ea}, so a flight that ends in OpenRocket's own NaN error on the desktop ends, with the
 *       asserts on, in an AssertionError (WASM-GC) or in a crash while building the assert's message
 *       (JS). Here it returns false.</li>
 *   <li><b>JVM casts.</b> Each float or double to int or long cast becomes a call to {@link JvmCasts}
 *       (see there for what TeaVM's JavaScript does instead).</li>
 *   <li><b>JVM rounding.</b> Each call to {@code Math.round} or {@code StrictMath.round} becomes a
 *       call to {@code JvmCasts.round}: TeaVM rounds a tie away from zero, the JVM toward positive
 *       infinity. Each call to {@code Math.rint} or {@code StrictMath.rint} becomes a call to
 *       {@code JvmCasts.rint}, which rounds a tie to even as the JVM does; TeaVM's returns its
 *       round.</li>
 *   <li><b>JVM order of arithmetic</b> (the JavaScript build only). A float or double sum or product
 *       that is the second operand of another keeps its parentheses (see {@link JsGrouping}).</li>
 * </ul>
 */
public final class JvmSemanticsPlugin implements TeaVMPlugin {

    private static final String CASTS = JvmCasts.class.getName();
    private static final String GROUPING = JsGrouping.class.getName();

    @Override
    public void install(TeaVMHost host) {
        host.add(new Transformer(host.getExtension(TeaVMJavaScriptHost.class) != null));
    }

    private static final class Transformer implements ClassHolderTransformer {
        private final boolean javaScript;

        Transformer(boolean javaScript) {
            this.javaScript = javaScript;
        }

        @Override
        public void transformClass(ClassHolder cls, ClassHolderTransformerContext context) {
            if (cls.getName().equals("java.lang.Class")) {
                disableAssertions(cls);
            }
            if (cls.getName().equals(CASTS)) {
                return;
            }
            for (MethodHolder method : cls.getMethods()) {
                Program program = method.getProgram();
                if (program != null) {
                    rewriteCasts(program);
                    if (javaScript) {
                        keepGrouping(program);
                    }
                }
            }
        }
    }

    private static void disableAssertions(ClassHolder cls) {
        MethodHolder method = cls.getMethod(new org.teavm.model.MethodDescriptor("desiredAssertionStatus",
                ValueType.BOOLEAN));
        int constants = 0;
        if (method != null && method.getProgram() != null) {
            for (BasicBlock block : method.getProgram().getBasicBlocks()) {
                for (Instruction insn : block) {
                    if (insn instanceof IntegerConstantInstruction constant) {
                        constant.setConstant(0);
                        constants++;
                    }
                }
            }
        }
        // A TeaVM whose method is not the one-constant body it was written against fails the build.
        if (constants != 1) {
            throw new IllegalStateException("jvmsemantics: java.lang.Class.desiredAssertionStatus() is not "
                    + "`return true` in this TeaVM; review JvmSemanticsPlugin before upgrading");
        }
    }

    private static void rewriteCasts(Program program) {
        // Collected first: replacing an instruction while walking its block ends the walk.
        List<CastNumberInstruction> casts = new ArrayList<>();
        for (BasicBlock block : program.getBasicBlocks()) {
            for (Instruction insn : block) {
                if (insn instanceof CastNumberInstruction cast) {
                    casts.add(cast);
                } else if (insn instanceof InvokeInstruction call && isMath(call.getMethod(), "round")) {
                    MethodReference m = call.getMethod();
                    call.setMethod(new MethodReference(CASTS, "round", m.parameterType(0), m.getReturnType()));
                } else if (insn instanceof InvokeInstruction call && isMath(call.getMethod(), "rint")) {
                    call.setMethod(new MethodReference(CASTS, "rint", ValueType.DOUBLE, ValueType.DOUBLE));
                }
            }
        }
        for (CastNumberInstruction cast : casts) {
            String helper = helperFor(cast.getSourceType(), cast.getTargetType());
            if (helper == null) {
                continue;
            }
            ValueType from = cast.getSourceType() == NumericOperandType.DOUBLE ? ValueType.DOUBLE : ValueType.FLOAT;
            ValueType to = cast.getTargetType() == NumericOperandType.LONG ? ValueType.LONG : ValueType.INTEGER;
            InvokeInstruction call = new InvokeInstruction();
            call.setType(InvocationType.SPECIAL);
            call.setMethod(new MethodReference(CASTS, helper, from, to));
            call.setArguments(cast.getValue());
            call.setReceiver(cast.getReceiver());
            call.setLocation(cast.getLocation());
            cast.replace(call);
        }
    }

    /**
     * Passes the second operand of each float or double + and * through {@link JsGrouping} when the
     * block computes it by an operation TeaVM would write without its parentheses. An operand from
     * another block is written as a variable, which needs none. TeaVM brackets the second operand of
     * - and / itself.
     */
    private static void keepGrouping(Program program) {
        for (BasicBlock block : program.getBasicBlocks()) {
            // Each variable's latest float arithmetic in this block, copies followed.
            Map<Variable, BinaryOperation> arithmetic = new HashMap<>();
            List<BinaryInstruction> nested = new ArrayList<>();
            for (Instruction insn : block) {
                if (insn instanceof BinaryInstruction binary) {
                    boolean real = isReal(binary.getOperandType());
                    if (real && losesParentheses(binary.getOperation(), arithmetic.get(binary.getSecondOperand()))) {
                        nested.add(binary);
                    }
                    arithmetic.put(binary.getReceiver(), real ? binary.getOperation() : null);
                } else if (insn instanceof AssignInstruction copy) {
                    arithmetic.put(copy.getReceiver(), arithmetic.get(copy.getAssignee()));
                }
            }
            for (BinaryInstruction binary : nested) {
                ValueType type = binary.getOperandType() == NumericOperandType.DOUBLE ? ValueType.DOUBLE : ValueType.FLOAT;
                InvokeInstruction group = new InvokeInstruction();
                group.setType(InvocationType.SPECIAL);
                group.setMethod(new MethodReference(GROUPING, "group", type, type));
                group.setArguments(binary.getSecondOperand());
                group.setReceiver(program.createVariable());
                group.setLocation(binary.getLocation());
                binary.insertPrevious(group);
                binary.setSecondOperand(group.getReceiver());
            }
        }
    }

    private static boolean isReal(NumericOperandType type) {
        return type == NumericOperandType.DOUBLE || type == NumericOperandType.FLOAT;
    }

    /** Whether TeaVM writes {@code x outer (y inner z)} without the parentheses. */
    private static boolean losesParentheses(BinaryOperation outer, BinaryOperation inner) {
        return switch (outer) {
            case ADD -> inner == BinaryOperation.ADD || inner == BinaryOperation.SUBTRACT;
            case MULTIPLY -> inner == BinaryOperation.MULTIPLY || inner == BinaryOperation.DIVIDE;
            default -> false;
        };
    }

    /** Math.name or StrictMath.name, of one argument. */
    private static boolean isMath(MethodReference m, String name) {
        return (m.getClassName().equals("java.lang.Math") || m.getClassName().equals("java.lang.StrictMath"))
                && m.getName().equals(name) && m.parameterCount() == 1;
    }

    private static String helperFor(NumericOperandType from, NumericOperandType to) {
        boolean fromDouble = from == NumericOperandType.DOUBLE;
        if (!fromDouble && from != NumericOperandType.FLOAT) {
            return null;
        }
        if (to == NumericOperandType.LONG) {
            return fromDouble ? "d2l" : "f2l";
        }
        if (to == NumericOperandType.INT) {
            return fromDouble ? "d2i" : "f2i";
        }
        return null;
    }
}
